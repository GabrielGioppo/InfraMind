"""Sugestões para revisão humana: nunca aprova uma ocorrência."""
import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from categories.models import Category
from gemini_api.client import analyze_occurrence_urgency, _local_urgency_analysis, suggest_occurrence_department
from history.models import OccurrenceHistory
from logs.models import Log
from occurrences.models import Occurrence
from occurrences.priority import calcular_prioridade

logger = logging.getLogger(__name__)
# Política inicial de SLA. As decisões ficam registradas no histórico.
POLITICA = {
    'critica': ('red', 6),
    'alta': ('red', 24),
    'media': ('yellow', 72),
    'baixa': ('green', 168),
}
NIVEIS = {'critical': 'critica', 'high': 'alta', 'medium': 'media', 'low': 'baixa'}


def preencher_sugestao(occurrence_id):
    snapshot = Occurrence.objects.select_related('category', 'subcategory').filter(pk=occurrence_id).first()
    if snapshot is None:
        return False
    if (snapshot.triagem != 'nova' or snapshot.status != 'open'
            or snapshot.is_duplicate or (snapshot.category_id and not snapshot.category.is_active)):
        return False
    categoria = snapshot.category
    if categoria is None:
        categorias = list(Category.objects.filter(is_active=True))
        categoria_id = suggest_occurrence_department(snapshot.title, snapshot.description, categorias)
        categoria = next((c for c in categorias if c.pk == categoria_id), None)
        if categoria is None:
            return False
    contexto = ' '.join(filter(None, [
        categoria.name,
        snapshot.subcategory.name if snapshot.subcategory else '',
        snapshot.description,
    ]))
    try:
        analise = analyze_occurrence_urgency(snapshot.title, contexto)
        nivel = NIVEIS.get(analise['urgency_level'], analise['urgency_level'])
        if nivel not in POLITICA:
            raise ValueError('Nível de urgência inválido')
        score = max(0, min(100, int(analise['urgency_score'])))
    except Exception:
        logger.warning('Usando classificação local para a ocorrência %s', snapshot.pk)
        analise = _local_urgency_analysis(snapshot.title, contexto)
        nivel = NIVEIS[analise['urgency_level']]
        score = analise['urgency_score']

    fonte = 'Gemini' if analise.get('analysis_source') == 'gemini' else 'regras locais'
    cor, horas = POLITICA[nivel]
    agora = timezone.now()
    with transaction.atomic():
        occ = Occurrence.objects.select_for_update().filter(pk=snapshot.pk).first()
        if occ is None:
            return False
        # Uma edição ou decisão humana durante a análise invalida a sugestão.
        campos = ('title', 'description', 'category_id', 'subcategory_id', 'importance_color', 'prazo_definido', 'updated_at')
        if (occ.triagem != 'nova' or occ.status != 'open' or occ.is_duplicate
                or any(getattr(occ, c) != getattr(snapshot, c) for c in campos)
                or not Category.objects.filter(pk=categoria.pk, is_active=True).exists()):
            return False
        prazo = occ.prazo_definido
        if not prazo or prazo <= agora:
            prazo = agora + timedelta(hours=horas)
        motivo = str(analise.get('urgency_reason') or 'Classificação pelo conteúdo da ocorrência.')[:200]
        texto = (
            f'Sugestão de triagem ({fonte}), aguardando aprovação humana. Urgência: {nivel} ({score}/100). '
            f'Setor: {categoria.name}. Importância: {occ.importance_color or cor}. '
            f'Prazo: {timezone.localtime(prazo):%d/%m/%Y %H:%M}. {motivo}'
        )
        keywords = analise.get('detected_keywords', [])
        if not isinstance(keywords, list):
            keywords = []
        campos_atualizados = {
            'category_id': categoria.pk,
            'triagem_obs': texto[:500], 'importance_color': occ.importance_color or cor,
            'prazo_definido': prazo, 'urgency_level': nivel, 'urgency_score': score,
            'urgency_reason': motivo, 'urgency_keywords': [str(k)[:80] for k in keywords[:20]],
            'updated_at': agora,
        }
        for campo, valor in campos_atualizados.items():
            setattr(occ, campo, valor)
        occ.priority = calcular_prioridade(occ)
        campos_atualizados['priority'] = occ.priority
        atualizado = Occurrence.objects.filter(
            pk=occ.pk, triagem='nova', status='open', is_duplicate=False,
        ).update(**campos_atualizados)
        if not atualizado:
            return False
        OccurrenceHistory.objects.create(
            occurrence=occ, user=None, previous_status=occ.status,
            new_status=occ.status, change_type='edit', observation=texto,
        )
        Log.objects.create(
            user=None, action='update', model_name='Occurrence', object_id=occ.pk,
            details={'triagem': 'sugestao_preenchida', 'fonte': fonte,
                     'urgency_level': nivel, 'urgency_score': score, 'detalhe': texto},
        )
    return True
