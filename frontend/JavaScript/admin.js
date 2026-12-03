// ============================================================
// ADMIN DASHBOARD — InfraMind 
// ============================================================
const API = 'http://127.0.0.1:8000';

// Mesmas chaves de sessão usadas por index.js / landing.js (im_access, im_refresh, im_user).
function getToken() { return localStorage.getItem('im_access'); }
function getRefresh() { return localStorage.getItem('im_refresh'); }

async function refreshToken() {
    const ref = getRefresh();
    if (!ref) return false;
    try {
        const r = await fetch(API + '/authentication/token/refresh/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh: ref })
        });
        if (!r.ok) return false;
        const d = await r.json();
        localStorage.setItem('im_access', d.access);
        if (d.refresh) localStorage.setItem('im_refresh', d.refresh);
        return true;
    } catch { return false; }
}

async function api(path, opts = {}) {
    const doFetch = () => {
        const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
        const token = getToken();
        if (token) headers['Authorization'] = 'Bearer ' + token;
        return fetch(API + path, { ...opts, headers });
    };
    let res = await doFetch();
    if (res.status === 401) {
        // Access token expirado (60 min): tenta renovar com o refresh token antes de deslogar.
        if (await refreshToken()) {
            res = await doFetch();
        } else {
            logout();
            return null;
        }
    }
    return res;
}

function logout() {
    ['im_access','im_refresh','im_user',
     'infraMind_access_token','infraMind_refresh_token',
     'infraMind_session_name','infraMind_session_email','infraMind_session_id']
        .forEach(k => localStorage.removeItem(k));
    window.location.href = 'landing.html';
}

// ── Perfis do painel ──────────────────────────────────────────
// admin: tudo | gestor: ocorrências do setor/cidade dele (importância, prazo, status) |
// equipe técnica: ocorrências do setor/cidade dela (só o status).
const PERFIL_ROTULO = { admin:'Administrador', gestor:'Gestor Público', equipe_tecnica:'Equipe Técnica', citizen:'Cidadão' };
const PAGINAS_SO_ADMIN = ['users', 'feedbacks', 'denuncias', 'logs', 'categories'];
const PAGINAS_SEM_EQUIPE = ['triagem'];   // a equipe técnica não faz triagem
let ME = null;

const souAdmin    = () => !!ME && (ME.user_type === 'admin' || ME.is_staff === true);
const souGestor   = () => !!ME && ME.user_type === 'gestor';
const souEquipe   = () => !!ME && ME.user_type === 'equipe_tecnica';
const podeGerir   = () => souAdmin() || souGestor();   // importância, prazo e mensagem ao cidadão

function aplicarPerfil() {
    if (!souAdmin()) document.querySelectorAll('[data-so-admin]').forEach(el => { el.style.display = 'none'; });
    if (souEquipe()) document.querySelectorAll('[data-sem-equipe]').forEach(el => { el.style.display = 'none'; });
    const rotulo = document.getElementById('admin-role');
    if (!rotulo) return;
    if (souAdmin()) { rotulo.textContent = 'Administrador'; return; }
    const local = [ME.setor_nome, ME.cidade && ME.uf ? `${ME.cidade}/${ME.uf}` : ''].filter(Boolean).join(' · ');
    rotulo.textContent = PERFIL_ROTULO[ME.user_type] + (local ? ' — ' + local : '');
    rotulo.title = rotulo.textContent;
}

function toast(msg, type = 'success') {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = type === 'success'
        ? `<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>${msg}`
        : `<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>${msg}`;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3500);
}

function fmt(dt) {
    if (!dt) return '—';
    return new Date(dt).toLocaleDateString('pt-BR');
}

function statusBadge(s) {
    const map = { open:'badge-open', in_progress:'badge-prog', resolved:'badge-done', closed:'badge-closed' };
    const lbl = { open:'Aberta', in_progress:'Em andamento', resolved:'Resolvida', closed:'Fechada' };
    return `<span class="badge ${map[s]||'badge-closed'}">${lbl[s]||s}</span>`;
}

function impBadge(c) {
    if (!c) return '<span style="color:var(--text3);font-size:12px">—</span>';
    const map = { green:'badge-green', yellow:'badge-yellow', red:'badge-red' };
    const lbl = { green:'Normal', yellow:'Médio', red:'Importante' };
    return `<span class="badge ${map[c]}">${lbl[c]}</span>`;
}

function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

function fmtDateTime(dt) {
    if (!dt) return '—';
    return new Date(dt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

// Prazo (SLA): data limite efetiva (sla_deadline) com a cor indicando a situação (sla_status)
function slaBadge(o) {
    if (!o.sla_deadline) return '<span style="color:var(--text3);font-size:12px">Sem prazo</span>';
    const map = {
        estourado: ['badge-red',    ' · atrasado'],
        proximo:   ['badge-yellow', ' · próximo'],
        ok:        ['badge-green',  ''],
    };
    const m = map[o.sla_status] || ['badge-closed', ' · concluída'];   // sla_status vazio = já encerrada
    const dia = fmt(o.sla_deadline);
    return `<span class="badge ${m[0]}" title="Limite: ${dia}">${dia}${m[1]}</span>`;
}

// Prioridade (cor de importância) como círculo colorido
function prioDot(o) {
    const lbl = { green:'Normal', yellow:'Médio', red:'Importante' };
    const c = lbl[o.importance_color] ? o.importance_color : 'none';
    const tip = c === 'none'
        ? 'Importância ainda não definida'
        : `Importância: ${lbl[c]} · pontuação ${o.priority || 0}`;
    return `<span class="prio-dot ${c}" title="${tip}"></span>`;
}

function rowClick(ev, id) {
    if (ev.target.closest('button, .imp-selector')) return;  // botões da linha têm ação própria
    openOccDetail(id);
}

// ── PAGE ROUTING ──
const pages = ['dashboard','triagem','occurrences','users','feedbacks','denuncias','logs','categories','map'];
function showPage(id) {
    if (PAGINAS_SEM_EQUIPE.includes(id) && souEquipe()) id = 'dashboard';
    if (PAGINAS_SO_ADMIN.includes(id) && !souAdmin()) { toast('Área restrita ao administrador', 'error'); id = 'dashboard'; }
    pages.forEach(p => {
        document.getElementById('page-'+p).classList.toggle('active', p === id);
        document.querySelectorAll('.nav-item').forEach(n => {
            if (n.getAttribute('onclick') === `showPage('${p}')`) n.classList.toggle('active', p === id);
        });
    });
    const titles = { dashboard:'Dashboard', triagem:'Triagem', occurrences:'Ocorrências', users:'Usuários', feedbacks:'Feedbacks', denuncias:'Suporte', logs:'Logs de Auditoria', categories:'Setores e subcategorias', map:'Mapa de Ocorrências' };
    document.getElementById('page-title').textContent = titles[id] || id;
    if (id === 'dashboard')   loadDashboard();
    if (id === 'triagem')     loadTriagem();
    if (id === 'occurrences') loadOccurrences();
    if (id === 'users')       loadUsers();
    if (id === 'feedbacks')   loadFeedbacks();
    if (id === 'denuncias')   loadDenuncias();
    if (id === 'logs')        loadLogs();
    if (id === 'categories')  loadCategories();
    if (id === 'map')         loadMapPage();
}

// ── MODAL ──
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
document.querySelectorAll('.modal-backdrop').forEach(b => b.addEventListener('click', e => { if (e.target === b) b.classList.remove('open'); }));

// ── DATA CACHES ──
let allOcc = [], allUsers = [], allCats = [], allLogs = [], allFeedbacks = [];

// ── DASHBOARD ──
// Gráfico de pizza das ocorrências por status: conic-gradient + legenda (sem biblioteca).
function renderStatusPie(grupos, rotulos, cores) {
    const el = document.getElementById('status-chart');
    const total = Object.values(grupos).reduce((a, b) => a + b, 0);
    const legenda = Object.entries(grupos).map(([k, v]) => {
        const pct = total ? Math.round((v / total) * 100) : 0;
        return `<li><span class="pie-dot" style="background:${cores[k]}"></span>
            <span class="pie-name">${rotulos[k]}</span>
            <span class="pie-val">${v} <small>(${pct}%)</small></span></li>`;
    }).join('');
    let fundo = 'var(--bg3)';
    if (total) {
        let acc = 0;
        fundo = 'conic-gradient(' + Object.entries(grupos).filter(([, v]) => v > 0).map(([k, v]) => {
            const ini = (acc / total) * 100; acc += v;
            return `${cores[k]} ${ini}% ${(acc / total) * 100}%`;
        }).join(', ') + ')';
    }
    el.innerHTML = `<div class="pie" style="background:${fundo}" role="img"
            aria-label="Ocorrências por status"><div class="pie-hole"><b>${total}</b><span>total</span></div></div>
        <ul class="pie-legend">${legenda}</ul>`;
}

async function loadDashboard() {
    try {
        const admin = souAdmin();
        const [rStats, rOcc, rUsers] = await Promise.all([
            admin ? api('/api/v1/statistics/') : Promise.resolve({ json: async () => ({}) }),
            api('/api/v1/occurrences/'),
            admin ? api('/api/v1/users/') : Promise.resolve({ json: async () => [] })
        ]);
        if (!rStats || !rOcc || !rUsers) return;

        const stats = await rStats.json();
        const occData = await rOcc.json();
        const userData = await rUsers.json();
        const occs = Array.isArray(occData) ? occData : (occData.results || []);
        const users = Array.isArray(userData) ? userData : (userData.results || []);

        // Gestor e equipe veem só o que é da área deles; os totais do sistema são do administrador.
        if (admin) document.getElementById('s-users').textContent = stats.total_usuarios ?? users.length;
        document.getElementById('s-occ').textContent = admin ? (stats.total_ocorrencias ?? occs.length) : occs.length;
        const resolved = occs.filter(o => o.status === 'resolved' || o.status === 'closed').length;
        const open = occs.filter(o => o.status === 'open').length;
        document.getElementById('s-resolved').textContent = resolved;
        document.getElementById('s-open').textContent = open;

        const atrasadas = occs.filter(o => o.sla_status === 'estourado').length;
        const alerta = document.getElementById('sla-alert');
        if (alerta) {
            alerta.style.display = atrasadas ? 'flex' : 'none';
            document.getElementById('sla-alert-text').textContent =
                `${atrasadas} ocorrência${atrasadas > 1 ? 's' : ''} com prazo (SLA) estourado${atrasadas > 1 ? 's' : ''}.`;
        }

        // gráfico de pizza (ocorrências por status)
        const statusGroups = { open:0, in_progress:0, resolved:0, closed:0 };
        occs.forEach(o => { if (statusGroups[o.status] !== undefined) statusGroups[o.status]++; });
        const labels = { open:'Aberta', in_progress:'Andamento', resolved:'Resolvida', closed:'Fechada' };
        const colors = { open:'var(--accent)', in_progress:'var(--yellow)', resolved:'var(--green)', closed:'var(--text3)' };
        renderStatusPie(statusGroups, labels, colors);

        // cats
        const rCats = await api('/api/v1/categories/');
        const catData = await rCats.json();
        allCats = Array.isArray(catData) ? catData : (catData.results || []);
        const catCount = {};
        occs.forEach(o => { if (o.category) catCount[o.category] = (catCount[o.category]||0)+1; });
        document.getElementById('cat-list').innerHTML = allCats.slice(0,6).map(c =>
            `<div style="display:flex;align-items:center;gap:10px;font-size:13px;">
                <span style="flex:1;color:var(--text)">${c.name}</span>
                <span style="font-family:var(--mono);font-size:11px;color:var(--text3)">${catCount[c.id]||0} ocs</span>
                <span class="badge ${c.is_active ? 'badge-active' : 'badge-inactive'}" style="font-size:10px">${c.is_active?'Ativa':'Inativa'}</span>
            </div>`
        ).join('') || '<div style="color:var(--text3);font-size:13px">Nenhuma categoria</div>';

        // recent occs
        const recent = [...occs].sort((a,b) => new Date(b.created_at)-new Date(a.created_at)).slice(0,8);
        document.getElementById('recent-occ-tbody').innerHTML = recent.length
            ? recent.map(o => `<tr class="row-link" onclick="openOccDetail(${o.id})">
                <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(o.title)}</td>
                <td>${statusBadge(o.status)}</td>
                <td>${prioDot(o)}</td>
                <td>${slaBadge(o)}</td>
                <td style="color:var(--text2);font-size:12px">${fmt(o.created_at)}</td>
            </tr>`).join('')
            : '<tr><td colspan="5" class="empty-state">Nenhuma ocorrência</td></tr>';

    } catch(e) { console.error(e); toast('Erro ao carregar dashboard','error'); }
}

// ── OCCURRENCES ──
let occPage = 1; const OCC_PER = 12;
async function loadOccurrences() {
    document.getElementById('occ-tbody').innerHTML = '<tr><td colspan="8" class="loading">Carregando...</td></tr>';
    try {
        const r = await api('/api/v1/occurrences/');
        if (!r) return;
        const data = await r.json();
        allOcc = Array.isArray(data) ? data : (data.results || []);
        occPage = 1;
        renderOcc();
    } catch(e) { toast('Erro ao carregar ocorrências','error'); }
}

// ============================================================
// TRIAGEM (colunas: Novos | Já passaram da triagem)
// ============================================================
let triOcc = [];

async function loadTriagem() {
    document.getElementById('tri-novas').innerHTML = '<div class="loading">Carregando...</div>';
    try {
        await garantirSetores();
        const r = await api('/api/v1/occurrences/');
        if (!r) return;
        const data = await r.json();
        triOcc = Array.isArray(data) ? data : (data.results || []);
        renderTriagem();
    } catch(e) { toast('Erro ao carregar a triagem', 'error'); }
}

async function atualizarContadorTriagem() {
    try {
        const r = await api('/api/v1/occurrences/?triagem=nova');
        if (!r || !r.ok) return;
        const d = await r.json();
        const n = (Array.isArray(d) ? d : (d.results || [])).length;
        const b = document.getElementById('triagem-count-badge');
        if (b) { b.textContent = n; b.style.display = n ? '' : 'none'; }
    } catch(e) {}
}

function renderTriagem() {
    const q = (document.getElementById('tri-search').value || '').toLowerCase();
    const casa = o => !q || [o.title, o.category_details?.name, o.subcategory_details?.name, o.city, o.address]
        .some(v => (v || '').toLowerCase().includes(q));
    const novas = triOcc.filter(o => o.triagem === 'nova' && casa(o));
    const feitas = triOcc.filter(o => o.triagem !== 'nova' && casa(o))
        .sort((a, b) => (b.triagem_em || '').localeCompare(a.triagem_em || ''));

    document.getElementById('tri-count-novas').textContent = novas.length;
    document.getElementById('tri-count-triadas').textContent = feitas.length;
    const badge = document.getElementById('triagem-count-badge');
    const totalNovas = triOcc.filter(o => o.triagem === 'nova').length;
    if (badge) { badge.textContent = totalNovas; badge.style.display = totalNovas ? '' : 'none'; }

    document.getElementById('tri-novas').innerHTML = novas.length
        ? novas.map(cardNova).join('') : '<div class="tri-empty">Nenhuma ocorrência nova para triar.</div>';
    document.getElementById('tri-triadas').innerHTML = feitas.length
        ? feitas.map(cardTriada).join('') : '<div class="tri-empty">Nada por aqui ainda.</div>';
}

function rotuloLocal(o) {
    return o.city ? `${o.city}${o.state ? '/' + o.state : ''}` : '';
}

const DEPARTAMENTOS_VISUAIS = {
    'saneamento basico': { cor:'#38bdf8', icone:'M12 3C9 7 6 10 6 14a6 6 0 0 0 12 0c0-4-3-7-6-11Z' },
    'iluminacao publica': { cor:'#facc15', icone:'M9 18h6m-5 3h4M8 13a6 6 0 1 1 8 0c-1 1-1 2-1 3H9c0-1 0-2-1-3ZM12 1v2M3 5l2 2m14 0 2-2' },
    'vias e pavimentacao': { cor:'#fb923c', icone:'M7 3 3 21m14-18 4 18M12 4v4m0 4v3m0 4v2' },
    'transito e sinalizacao': { cor:'#f87171', icone:'M9 3h6v15H9zM12 18v3m-3 0h6M12 6h.01M12 10h.01M12 14h.01M6 5l3 2m9-2-3 2' },
    'drenagem e alagamentos': { cor:'#22d3ee', icone:'M3 8q3-3 6 0t6 0t6 0M3 14q3-3 6 0t6 0t6 0M3 20q3-3 6 0t6 0t6 0' },
    'limpeza urbana e residuos': { cor:'#a3e635', icone:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7' },
    'areas verdes e arborizacao': { cor:'#4ade80', icone:'M12 3 5 11h3l-4 6h7v4h2v-4h7l-4-6h3L12 3Z' },
    'defesa civil e riscos': { cor:'#fb7185', icone:'M12 3 2 21h20L12 3ZM12 9v5m0 3v1' },
    'transporte publico': { cor:'#a78bfa', icone:'M6 3h12v15H6V3ZM6 10h12M9 3v7M6 18v3m12-3v3M9 14h.01M15 14h.01' },
    'espacos publicos e equipamentos': { cor:'#f472b6', icone:'M4 10h16v5H4zM6 15v6m12-6v6M6 10V5h12v5M2 15h20' },
    'meio ambiente e saude publica': { cor:'#2dd4bf', icone:'M20 3C8 3 3 9 5 16c7 4 15-1 15-13ZM5 20l10-10' },
    'outros': { cor:'#94a3b8', icone:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' },
};

function departamentoTriagem(o, categoriaId = o.category) {
    const categoria = allCats.find(c => String(c.id) === String(categoriaId))
        || (categoriaId && String(categoriaId) === String(o.category) ? o.category_details : null);
    const chave = (categoria?.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const visual = DEPARTAMENTOS_VISUAIS[chave] || DEPARTAMENTOS_VISUAIS.outros;
    return { categoria, ...visual };
}

function indicacaoDepartamento(o, categoriaId = o.category) {
    const { categoria, icone } = departamentoTriagem(o, categoriaId);
    const alterado = categoria && String(categoria.id) !== String(o.category);
    const detalhe = !categoria ? 'Selecione o setor responsável antes de aprovar.'
        : alterado ? 'Encaminhamento selecionado para aprovação.'
        : o.subcategory_details?.name || 'Identificado automaticamente pela categoria.';
    return `<span class="tri-departamento-icone" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icone}"/></svg>
        </span><div class="tri-departamento-texto">
            <span class="tri-departamento-label">Departamento responsável</span>
            <strong>${esc(categoria?.name || 'Departamento a definir')}</strong>
            <span class="tri-departamento-detalhe">${esc(detalhe)}</span>
        </div>`;
}

function atualizarDepartamentoTriagem(id) {
    const o = triOcc.find(occ => occ.id === id);
    const categoriaId = document.getElementById(`tri-setor-${id}`).value;
    const { cor } = departamentoTriagem(o, categoriaId);
    document.getElementById(`tri-card-${id}`).style.setProperty('--departamento-cor', cor);
    document.getElementById(`tri-departamento-${id}`).innerHTML = indicacaoDepartamento(o, categoriaId);
}

function rotuloUrgencia(o) {
    const cores = { critica:'red', alta:'red', media:'yellow', baixa:'green' };
    if (!o.urgency_level || (!o.urgency_score && !o.urgency_reason)) return '';
    return `<span class="badge badge-${cores[o.urgency_level] || 'gray'}" title="${esc(o.urgency_reason || 'Classificação de urgência')}">Urgência: ${esc(URGENCY_LABEL[o.urgency_level] || o.urgency_level)}</span>`;
}

function cardNova(o) {
    const urg = rotuloUrgencia(o);
    return `<article class="tri-card tri-card-departamento" id="tri-card-${o.id}" style="--departamento-cor:${departamentoTriagem(o).cor}">
        <div class="tri-top">
            <div class="tri-title" onclick="openOccDetail(${o.id})">#${o.id} · ${esc(o.title)}</div>${urg}
        </div>
        <div class="tri-meta"><span>${esc(rotuloLocal(o))}</span><span>${fmt(o.created_at)}</span><span>${o.validation_count || 0} validações</span></div>
        ${o.description ? `<div class="tri-desc">${esc(o.description)}</div>` : ''}
        ${o.triagem_obs?.startsWith('Sugestão de triagem') ? `<div class="tri-ai-summary"><strong>Resumo para revisão do gestor</strong><span>${esc(o.triagem_obs)}</span></div>` : ''}
        <div class="tri-departamento" id="tri-departamento-${o.id}" aria-live="polite">${indicacaoDepartamento(o)}</div>
        <div class="tri-form">
            <div><label>Importância *</label>
                <select id="tri-imp-${o.id}">
                    <option value="">Escolha...</option>
                    <option value="green" ${o.importance_color === 'green' ? 'selected' : ''}>🟢 Normal</option>
                    <option value="yellow" ${o.importance_color === 'yellow' ? 'selected' : ''}>🟡 Médio</option>
                    <option value="red" ${o.importance_color === 'red' ? 'selected' : ''}>🔴 Importante</option>
                </select></div>
            <div><label>Prazo para resolver *</label>
                <div style="display:flex;gap:6px">
                    <input type="date" id="tri-dia-${o.id}" value="${o.prazo_definido ? o.prazo_definido.slice(0, 10) : ''}">
                    <input type="time" id="tri-hora-${o.id}" value="${o.prazo_definido ? o.prazo_definido.slice(11, 16) : ''}" title="Horário limite (opcional)" style="max-width:96px">
                </div></div>
            <div class="full"><label>Urgência</label>
                <select id="tri-urg-${o.id}">
                    ${Object.entries(URGENCY_LABEL).map(([k,v]) => `<option value="${k}" ${o.urgency_level === k ? 'selected' : ''}>${v}</option>`).join('')}
                </select></div>
            <div class="full"><label>Departamento / setor responsável</label>
                <select id="tri-setor-${o.id}" onchange="atualizarDepartamentoTriagem(${o.id})">
                    <option value="" ${!o.category ? 'selected' : ''}>Selecione o departamento...</option>
                    ${opcoesSetores(o.category)}</select></div>
        </div>
        <div class="tri-actions">
            <button class="btn btn-ghost btn-sm" onclick="rejeitarTriagem(${o.id})">Rejeitar</button>
            <button class="btn btn-ghost btn-sm" onclick="preencherTriagemIA(${o.id}, this)">Preencher com IA</button>
            <button class="btn btn-ghost btn-sm" onclick="aprovarTriagem(${o.id})">Aprovar triagem</button>
        </div>
    </article>`;
}

function cardTriada(o) {
    const rejeitada = o.triagem === 'rejeitada';
    const quem = o.triagem_por_nome ? ` por @${esc(o.triagem_por_nome)}` : '';
    return `<article class="tri-card tri-card-departamento ${rejeitada ? 'rejeitada' : ''}" style="--departamento-cor:${departamentoTriagem(o).cor}">
        <div class="tri-top">
            <div class="tri-title" onclick="openOccDetail(${o.id})">#${o.id} · ${esc(o.title)}</div>
            ${rejeitada ? '<span class="badge badge-red">Rejeitada</span>' : impBadge(o.importance_color)}
        </div>
        <div class="tri-meta"><span>${esc(rotuloLocal(o))}</span>${statusBadge(o.status)}${rejeitada ? '' : slaBadge(o)}</div>
        <div class="tri-departamento">${indicacaoDepartamento(o)}</div>
        ${rotuloUrgencia(o)}
        ${!rejeitada && o.equipe_responsavel_nome ? `<div class="tri-meta"><span>Equipe: @${esc(o.equipe_responsavel_nome)}</span></div>` : ''}
        ${rejeitada && o.triagem_obs ? `<div class="tri-motivo">Motivo: ${esc(o.triagem_obs)}</div>` : ''}
        ${o.triagem_em ? `<div class="tri-meta"><span>${rejeitada ? 'Rejeitada' : 'Triada'} em ${fmtDateTime(o.triagem_em)}${quem}</span></div>` : ''}
        <div class="tri-actions">
            <button class="btn btn-ghost btn-sm" onclick="openOccDetail(${o.id})">Ver</button>
            ${rejeitada ? '' : `<button class="btn btn-ghost btn-sm" onclick="openOccModal(${o.id})">Gerenciar</button>`}
        </div>
    </article>`;
}

function mensagemDeErro(d) {
    if (!d || typeof d !== 'object') return 'Erro ao salvar.';
    if (d.detail) return d.detail;
    const nomes = { parecer_encerramento:'Parecer', evidencia:'Foto da resolução', equipe:'Equipe', gestor:'Gestor', status:'Status', importance_color:'Importância', prazo_definido:'Prazo', category:'Setor', subcategory:'Subcategoria', observacao:'Motivo' };
    return Object.entries(d).map(([k, m]) => `${nomes[k] || k}: ${[].concat(m).join(' ')}`).join(' · ');
}

async function preencherTriagemIA(id, botao) {
    botao.disabled = true;
    botao.textContent = 'Analisando urgência…';
    try {
        const r = await api(`/api/v1/occurrences/${id}/sugestao-triagem/`, { method:'POST', body:'{}' });
        if (!r) return;
        const dados = await r.json();
        if (!r.ok) { toast(mensagemDeErro(dados), 'error'); return; }
        toast('Sugestão preenchida. Revise os campos e aprove manualmente.', 'success');
        await loadTriagem();
    } catch { toast('Erro ao preencher a sugestão de triagem.', 'error'); }
    finally { botao.disabled = false; botao.textContent = 'Preencher com IA'; }
}

async function preencherPendentesComIA() {
    const botao = document.getElementById('tri-ai-pendentes');
    const pendentes = triOcc.filter(o => o.triagem === 'nova' && o.status === 'open' && !o.is_duplicate);
    if (!pendentes.length) { toast('Não há ocorrências novas para preencher.', 'info'); return; }
    botao.disabled = true;
    let preenchidas = 0;
    try {
        for (const [i, o] of pendentes.entries()) {
            botao.textContent = `Analisando ${i + 1} de ${pendentes.length}…`;
            const r = await api(`/api/v1/occurrences/${o.id}/sugestao-triagem/`, { method:'POST', body:'{}' });
            if (!r) break;
            if (r.ok) preenchidas++;
        }
        await loadTriagem();
        toast(`${preenchidas} de ${pendentes.length} sugestões preenchidas. A aprovação continua manual.`, preenchidas === pendentes.length ? 'success' : 'info');
    } catch {
        await loadTriagem();
        toast('Processamento interrompido. As sugestões concluídas foram salvas.', 'error');
    } finally {
        botao.disabled = false;
        botao.textContent = 'Preencher pendentes com IA';
    }
}

async function aprovarTriagem(id) {
    const v = nome => document.getElementById(`${nome}-${id}`).value;
    const dia = v('tri-dia'), hora = v('tri-hora');
    const setor = v('tri-setor');
    if (!setor) {
        toast('Selecione o departamento responsável antes de aprovar.', 'error');
        document.getElementById(`tri-setor-${id}`).focus();
        return;
    }
    const importancia = v('tri-imp');
    if (!importancia || !dia) {
        toast('Preencha a importância e o prazo antes de aprovar.', 'error');
        return;
    }
    const corpo = { acao:'aprovar', importance_color:importancia, category:Number(setor),
                    urgency_level:v('tri-urg'), prazo_definido:hora ? `${dia}T${hora}` : dia };
    await enviarTriagem(id, corpo, 'Triagem aprovada');
}

async function rejeitarTriagem(id) {
    const motivo = (prompt('Motivo da rejeição (ex.: conteúdo falso, duplicada, fora do escopo):') || '').trim();
    if (!motivo) return;
    await enviarTriagem(id, { acao: 'rejeitar', observacao: motivo }, 'Ocorrência rejeitada');
}

async function enviarTriagem(id, corpo, msgOk) {
    try {
        const r = await api(`/api/v1/occurrences/${id}/triagem/`, { method:'POST', body: JSON.stringify(corpo) });
        if (!r) return;
        if (!r.ok) { toast(mensagemDeErro(await r.json().catch(() => null)), 'error'); return; }
        toast(msgOk);
        await loadTriagem();
    } catch(e) { toast('Erro de conexão', 'error'); }
}

function filterOcc() { occPage = 1; renderOcc(); }

function renderOcc() {
    const search = (document.getElementById('occ-search').value || '').toLowerCase();
    const sf = document.getElementById('occ-status-filter').value;
    const cf = document.getElementById('occ-color-filter').value;
    const filtered = allOcc.filter(o =>
        (!search || o.title.toLowerCase().includes(search)) &&
        (!sf || o.status === sf) &&
        (!cf || o.importance_color === cf)
    );
    const total = filtered.length;
    const start = (occPage-1)*OCC_PER;
    const slice = filtered.slice(start, start+OCC_PER);

    document.getElementById('occ-tbody').innerHTML = slice.length
        ? slice.map(o => `<tr class="row-link" onclick="rowClick(event,${o.id})">
            <td style="font-family:var(--mono);font-size:11px;color:var(--text3)">#${o.id}</td>
            <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(o.title)}">${esc(o.title)}</td>
            <td>${statusBadge(o.status)}</td>
            <td>
                <div class="imp-selector">
                    ${['green','yellow','red'].map(c=>`<div class="imp-btn ${c}-btn${o.importance_color===c?' selected':''}" title="${c}" ${podeGerir() ? `onclick="quickSetImportance(${o.id},'${c}',this)"` : 'style="pointer-events:none;cursor:default"'}></div>`).join('')}
                </div>
            </td>
            <td>${slaBadge(o)}</td>
            <td><span style="font-family:var(--mono);font-size:12px;color:var(--text2)">${o.validation_count||0}</span></td>
            <td style="color:var(--text2);font-size:12px">${fmt(o.created_at)}</td>
            <td>
                <div style="display:flex;gap:6px">
                    <button class="btn btn-ghost btn-sm" onclick="openOccDetail(${o.id})">Ver</button>
                    <button class="btn btn-ghost btn-sm" onclick="openOccModal(${o.id})">Editar</button>
                    ${souAdmin() ? `<button class="btn btn-danger btn-sm" onclick="deleteOcc(${o.id})">Del</button>` : ''}
                </div>
            </td>
        </tr>`).join('')
        : '<tr><td colspan="8" class="empty-state">Nenhuma ocorrência encontrada</td></tr>';

    const pages = Math.ceil(total/OCC_PER);
    document.getElementById('occ-pagination').innerHTML =
        `<span class="pagination-info">${total} ocorrências — pág. ${occPage}/${pages||1}</span>
        <div class="pagination-btns">
            <button class="pg-btn" onclick="occPage=Math.max(1,occPage-1);renderOcc()">‹</button>
            ${Array.from({length:Math.min(pages,5)},(_,i)=>`<button class="pg-btn${i+1===occPage?' active':''}" onclick="occPage=${i+1};renderOcc()">${i+1}</button>`).join('')}
            <button class="pg-btn" onclick="occPage=Math.min(${pages||1},occPage+1);renderOcc()">›</button>
        </div>`;
}

async function quickSetImportance(id, color, btn) {
    const row = btn.closest('tr');
    row.querySelectorAll('.imp-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    try {
        const r = await api(`/api/v1/occurrences/${id}/`, { method:'PATCH', body: JSON.stringify({ importance_color: color }) });
        if (!r || !r.ok) { toast('Erro ao atualizar','error'); return; }
        const idx = allOcc.findIndex(o => o.id === id);
        if (idx !== -1) allOcc[idx].importance_color = color;
        toast('Importância atualizada');
    } catch(e) { toast('Erro de conexão','error'); }
}

async function openOccModal(id) {
    let occ = allOcc.find(o => o.id === id);
    if (!occ) {  // vindo do dashboard/mapa, a lista pode não estar carregada
        try {
            const r = await api(`/api/v1/occurrences/${id}/`);
            if (r && r.ok) occ = await r.json();
        } catch (e) { console.error(e); }
    }
    if (!occ) { toast('Ocorrência não encontrada', 'error'); return; }

    _reopenDetailAfterSave = document.getElementById('occ-detail-modal').classList.contains('open');
    closeModal('occ-detail-modal');

    // Equipe técnica só atualiza o status: esconde importância, prazo e mensagem.
    document.querySelectorAll('#occ-modal [data-so-gestao]').forEach(el => { el.style.display = podeGerir() ? '' : 'none'; });
    document.getElementById('edit-occ-id').value = id;
    document.getElementById('edit-occ-name').textContent = `#${occ.id} · ${occ.title}`;
    setChip('edit-occ-status', occ.status || 'open');
    setChip('edit-occ-importance', occ.importance_color || '');
    // prazo_definido chega em ISO no fuso do projeto (ex.: 2026-10-21T18:00:00-03:00).
    document.getElementById('edit-occ-deadline').value = occ.prazo_definido ? occ.prazo_definido.slice(0, 10) : '';
    document.getElementById('edit-occ-deadline-time').value = occ.prazo_definido ? occ.prazo_definido.slice(11, 16) : '';
    document.getElementById('edit-occ-feedback').value = '';
    document.getElementById('edit-occ-parecer').value = occ.parecer_encerramento || '';
    document.getElementById('edit-occ-foto-file').value = '';
    renderFotosResolucao(occ);
    await prepararDesignacao(occ);
    document.getElementById('edit-occ-deadline-hint').textContent = occ.prazo_definido
        ? `Prazo atual: ${fmtDateTime(occ.prazo_definido)}. Escolha outra data ou horário para reajustar.`
        : (occ.sla_deadline
            ? `Sem prazo definido pelo admin; hoje o limite vem do tempo estimado (${fmtDateTime(occ.sla_deadline)}). Escolha data e horário para substituí-lo.`
            : 'Sem prazo definido. Escolha a data e, se quiser, o horário.');
    if (occ.triagem === 'triada' && ['open','in_progress'].includes(occ.status)) {
        document.getElementById('edit-occ-deadline-hint').textContent += ' Limpar a importância ou o prazo devolve a ocorrência para Novos e remove as designações.';
    }
    openModal('occ-modal');
}

let _reopenDetailAfterSave = false;

// Grupo de opções (estilo checkbox, uma por vez): lê e grava o valor marcado.
function getChip(id) {
    const bolinha = document.querySelector(`#${id} .imp-btn.selected`);
    if (bolinha) return bolinha.dataset.value;
    const marcado = document.querySelector(`#${id} input:checked`);
    return marcado ? marcado.value : '';
}
function setChip(id, valor) {
    document.querySelectorAll(`#${id} input`).forEach(i => { i.checked = (i.value === (valor || '')); });
    if (id === 'edit-occ-importance') marcarImp(valor || '');
}

// Importância: três bolinhas (mesmo visual da tabela). Clicar na marcada de novo limpa.
const ROTULO_IMP = { green:'Normal', yellow:'Médio', red:'Importante' };
function marcarImp(valor) {
    document.querySelectorAll('#edit-occ-importance .imp-btn').forEach(b => b.classList.toggle('selected', b.dataset.value === valor));
    document.getElementById('edit-occ-imp-label').textContent = ROTULO_IMP[valor] || 'Não definido';
}
function pickImp(el) {
    marcarImp(el.classList.contains('selected') ? '' : el.dataset.value);
}

// ── Designação, foto da resolução e disponibilidade (item 8) ──
function renderFotosResolucao(occ) {
    const fotos = (occ.images || []).filter(i => i.etapa === 'resolucao');
    document.getElementById('edit-occ-fotos-res').innerHTML = fotos.map(i => {
        const s = esc(imgSrc(i.image || i.url));
        return `<img src="${s}" alt="Foto da resolução" style="width:72px;height:72px;object-fit:cover;border-radius:6px;border:1px solid var(--border)">`;
    }).join('') || '<span style="font-size:12px;color:var(--text3)">Nenhuma foto de resolução ainda.</span>';
}

async function prepararDesignacao(occ) {
    const bloco = document.getElementById('edit-atend-designar');
    const info = document.getElementById('edit-atend-equipe-info');
    bloco.style.display = 'none'; info.style.display = 'none';
    if (souEquipe()) {
        info.style.display = '';
        document.getElementById('edit-occ-atend-info').textContent = occ.equipe_responsavel === ME.id
            ? 'Esta ocorrência foi designada para você.' : 'Esta ocorrência não foi designada para você.';
        return;
    }
    if (occ.triagem !== 'triada') return;
    try {
        const r = await api(`/api/v1/occurrences/${occ.id}/candidatos/`);
        if (!r || !r.ok) return;
        const c = await r.json();
        const opcoes = (lista, atual, vazio) => `<option value="">${vazio}</option>` + lista.map(p =>
            `<option value="${p.id}" ${p.id === atual ? 'selected' : ''} ${!p.disponivel && p.id !== atual ? 'disabled' : ''}>@${esc(p.username)}${p.disponivel ? '' : ' (indisponível)'}</option>`).join('');
        document.getElementById('edit-occ-equipe').innerHTML = opcoes(c.equipe, c.equipe_atual, 'Sem equipe designada');
        const gw = document.getElementById('edit-occ-gestor-wrap');
        gw.style.display = souAdmin() ? '' : 'none';
        if (souAdmin()) document.getElementById('edit-occ-gestor').innerHTML = opcoes(c.gestores, c.gestor_atual, 'Sem gestor designado');
        bloco.style.display = '';
    } catch (e) { console.error(e); }
}

async function designarOcc() {
    const id = Number(document.getElementById('edit-occ-id').value);
    const corpo = { equipe: Number(document.getElementById('edit-occ-equipe').value) || null };
    if (souAdmin()) corpo.gestor = Number(document.getElementById('edit-occ-gestor').value) || null;
    try {
        const r = await api(`/api/v1/occurrences/${id}/designar/`, { method:'POST', body: JSON.stringify(corpo) });
        if (!r) return;
        if (!r.ok) { toast(mensagemDeErro(await r.json().catch(() => null)), 'error'); return; }
        toast('Designação salva');
        await refreshAfterOccChange(id);
        if (!document.getElementById('occ-detail-modal').classList.contains('open')) return;
    } catch (e) { toast('Erro de conexão', 'error'); }
}

async function enviarFotoResolucao() {
    const input = document.getElementById('edit-occ-foto-file');
    const arquivo = input.files[0];
    if (!arquivo) return;
    const id = Number(document.getElementById('edit-occ-id').value);
    const fd = new FormData();
    fd.append('occurrence', id); fd.append('image', arquivo); fd.append('etapa', 'resolucao');
    try {
        const r = await fetch(API + '/api/v1/images/', { method:'POST', headers: { Authorization: 'Bearer ' + getToken() }, body: fd });
        if (!r.ok) { toast(mensagemDeErro(await r.json().catch(() => null)), 'error'); input.value = ''; return; }
        const o = await (await api(`/api/v1/occurrences/${id}/`)).json();
        renderFotosResolucao(o);
        toast('Foto da resolução enviada');
    } catch (e) { toast('Erro de conexão', 'error'); }
    input.value = '';
}

function mostrarDisponibilidade() {
    if (!souEquipe()) return;
    const wrap = document.getElementById('disp-wrap');
    wrap.style.display = 'flex';
    document.getElementById('disp-toggle').checked = ME.disponivel !== false;
}

async function alternarDisponibilidade(valor) {
    try {
        const r = await api('/api/v1/users/me/', { method:'PATCH', body: JSON.stringify({ disponivel: valor }) });
        if (!r || !r.ok) throw new Error();
        ME.disponivel = valor;
        toast(valor ? 'Você está disponível para novas designações' : 'Você está marcado como indisponível');
    } catch (e) {
        document.getElementById('disp-toggle').checked = !valor;
        toast('Não foi possível atualizar a disponibilidade', 'error');
    }
}

// Data + horário opcional. Sem horário, o backend assume 23:59:59.
function prazoDoFormulario() {
    const dia = document.getElementById('edit-occ-deadline').value;
    const hora = document.getElementById('edit-occ-deadline-time').value;
    if (!dia) return null;
    return hora ? `${dia}T${hora}` : dia;
}

async function saveOcc() {
    const id = Number(document.getElementById('edit-occ-id').value);
    const payload = { status: getChip('edit-occ-status'),
                      parecer_encerramento: document.getElementById('edit-occ-parecer').value.trim() };
    if (podeGerir()) {
        payload.importance_color = getChip('edit-occ-importance') || null;
        payload.prazo_definido = prazoDoFormulario();
    }
    const comment = podeGerir() ? document.getElementById('edit-occ-feedback').value.trim() : '';
    try {
        const r = await api(`/api/v1/occurrences/${id}/`, { method:'PATCH', body: JSON.stringify(payload) });
        if (!r || !r.ok) {
            let msg = 'Erro ao salvar';
            try { msg = mensagemDeErro(await r.json()); } catch (e) {}
            toast(msg, 'error');
            return;
        }
        let feedbackFailed = false;
        if (comment) {
            const rf = await api('/api/v1/feedbacks/', { method:'POST', body: JSON.stringify({ occurrence: id, comment }) });
            feedbackFailed = !rf || !rf.ok;
        }
        closeModal('occ-modal');
        if (feedbackFailed) toast('Ocorrência salva, mas a atualização para o cidadão não foi enviada', 'error');
        else toast(comment ? 'Ocorrência atualizada e cidadão informado' : 'Ocorrência atualizada');
        await refreshAfterOccChange(id);
    } catch(e) { toast('Erro de conexão','error'); }
}

// Recarrega a tela que está aberta e, se o usuário veio do detalhe, volta para ele
async function refreshAfterOccChange(id) {
    const active = (document.querySelector('.page.active')?.id || '').replace('page-', '');
    if (active === 'occurrences') await loadOccurrences();
    else if (active === 'triagem') await loadTriagem();
    else if (active === 'dashboard') loadDashboard();
    else if (active === 'map') loadMapPage();
    if (_reopenDetailAfterSave) { _reopenDetailAfterSave = false; openOccDetail(id); }
}

// ── DETALHE DA OCORRÊNCIA (somente leitura) ──
let _detailMap = null;
const URGENCY_LABEL = { critica:'Crítica', alta:'Alta', media:'Média', baixa:'Baixa' };

function imgSrc(raw) {
    if (!raw) return null;
    return raw.startsWith('http') ? raw : API + raw;
}

async function openOccDetail(id) {
    const body = document.getElementById('occ-detail-body');
    if (_detailMap) { _detailMap.remove(); _detailMap = null; }
    document.getElementById('occ-detail-title').textContent = `Ocorrência #${id}`;
    document.getElementById('occ-detail-edit-btn').onclick = () => openOccModal(id);
    body.innerHTML = '<div class="loading">Carregando...</div>';
    openModal('occ-detail-modal');

    try {
        const [r, rh] = await Promise.all([
            api(`/api/v1/occurrences/${id}/`),
            api(`/api/v1/occurrences/${id}/history/`),
        ]);
        if (!r) return;
        if (!r.ok) { body.innerHTML = '<div class="empty-state">Ocorrência não encontrada</div>'; return; }
        const o = await r.json();
        let hist = [];
        if (rh && rh.ok) { const d = await rh.json(); hist = Array.isArray(d) ? d : (d.results || []); }

        const fotosReg = (o.images || []).filter(i => i.etapa !== 'resolucao');
        const fotosRes = (o.images || []).filter(i => i.etapa === 'resolucao');
        const img = fotosReg.length ? imgSrc(fotosReg[0].image || fotosReg[0].url) : null;
        const lat = parseFloat(o.latitude), lng = parseFloat(o.longitude);
        const hasCoords = !isNaN(lat) && !isNaN(lng);
        const reporter = o.user_details?.username ? '@' + o.user_details.username : 'Anônimo';
        const urg = o.urgency_level
            ? `${URGENCY_LABEL[o.urgency_level] || o.urgency_level}${o.urgency_score ? ` (${o.urgency_score}/100)` : ''}`
            : '—';

        const notes = (o.feedbacks || []).map(f => {
            const official = !f.rating;
            const who = esc(f.user_details?.username || `Usuário #${f.user}`);
            const tag = official
                ? '<span class="badge badge-admin">Atualização oficial</span>'
                : `<span class="badge badge-citizen">Cidadão · ${'★'.repeat(f.rating)}</span>`;
            return `<div class="od-note">
                <div class="od-note-head"><span>${who} ${tag}</span><span class="od-note-date">${fmtDateTime(f.created_at)}</span></div>
                <p>${esc(f.comment)}</p>
            </div>`;
        }).join('') || '<div style="color:var(--text3);font-size:13px">Nenhuma atualização enviada ainda.</div>';

        const timeline = hist.map(h => {
            const text = h.change_type === 'status'
                ? `${statusBadge(h.previous_status || '—')} → ${statusBadge(h.new_status || '—')}`
                : '';
            const obs = h.observation ? `<span>${esc(h.observation)}</span>` : '';
            return `<div class="od-tl-item">
                <div class="od-tl-date">${fmtDateTime(h.changed_at)}</div>
                <div class="od-tl-text">${text}${obs}</div>
            </div>`;
        }).join('') || '<div style="color:var(--text3);font-size:13px">Sem alterações registradas.</div>';

        body.innerHTML = `<div class="od-layout"><div class="od-col">
            ${img ? `<img class="od-hero" src="${img}" alt="" onerror="this.style.display='none'">` : ''}
            <div style="font-size:16px;font-weight:600;margin-bottom:4px">${esc(o.title)}</div>
            <div style="font-size:12px;color:var(--text3);margin-bottom:16px">Registrada em ${fmtDateTime(o.created_at)}</div>
            <div class="detail-grid">
                <div class="detail-field"><label>Status</label>${statusBadge(o.status)}</div>
                <div class="detail-field"><label>Importância</label>${impBadge(o.importance_color)}</div>
                <div class="detail-field"><label>Prazo</label>${slaBadge(o)}</div>
                <div class="detail-field"><label>Urgência (IA)</label><span>${esc(urg)}</span></div>
                <div class="detail-field"><label>Setor</label><span>${esc(o.category_details?.name || '—')}</span></div>
                <div class="detail-field"><label>Subcategoria</label><span>${esc(o.subcategory_details?.name || '—')}</span></div>
                <div class="detail-field"><label>Cidadão</label><span>${esc(reporter)}</span></div>
                <div class="detail-field"><label>Validações</label><span>${o.validation_count || 0} confirmação(ões)</span></div>
                <div class="detail-field"><label>Prazo limite</label><span>${o.sla_deadline ? fmtDateTime(o.sla_deadline) : '—'}</span></div>
                <div class="detail-field" style="grid-column:1/-1"><label>Endereço</label><span>${esc(o.address || '—')}</span></div>
            </div>
            ${(o.gestor_responsavel_nome || o.equipe_responsavel_nome) ? `<div class="detail-grid">
                <div class="detail-field"><label>Gestor responsável</label><span>${esc(o.gestor_responsavel_nome ? '@' + o.gestor_responsavel_nome : '—')}</span></div>
                <div class="detail-field"><label>Equipe técnica</label><span>${esc(o.equipe_responsavel_nome ? '@' + o.equipe_responsavel_nome : '—')}</span></div>
            </div>` : ''}
            </div><div class="od-col">
            <div class="od-section"><div class="od-section-title">Descrição</div>
                <div class="od-desc">${esc(o.description || '—')}</div></div>
            ${o.urgency_reason ? `<div class="od-section"><div class="od-section-title">Análise da IA</div>
                <div class="od-desc">${esc(o.urgency_reason)}</div></div>` : ''}
            ${(o.parecer_encerramento || fotosRes.length) ? `<div class="od-section"><div class="od-section-title">Resolução</div>
                ${o.parecer_encerramento ? `<div class="od-desc">${esc(o.parecer_encerramento)}</div>` : ''}
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${fotosRes.map(i => {
                    const s = imgSrc(i.image || i.url);
                    return `<a href="${esc(s)}" target="_blank" rel="noopener"><img src="${esc(s)}" alt="Foto da resolução" style="width:110px;height:110px;object-fit:cover;border-radius:6px;border:1px solid var(--border)"></a>`;
                }).join('')}</div></div>` : ''}
            ${hasCoords ? `<div class="od-section"><div class="od-section-title">Localização</div>
                <div id="occ-detail-map" class="od-map"></div></div>` : ''}
            </div><div class="od-col">
            <div class="od-section"><div class="od-section-title">Atualizações e feedbacks</div>${notes}</div>
            <div class="od-section"><div class="od-section-title">Histórico</div><div class="od-tl">${timeline}</div></div>
            </div></div>
        `;

        if (hasCoords) {
            await loadLeaflet();
            if (!document.getElementById('occ-detail-map')) return;  // o modal foi fechado/trocado
            _detailMap = L.map('occ-detail-map').setView([lat, lng], 16);
            L.tileLayer(OSM_TILES, { attribution: OSM_ATTRIBUTION, maxZoom: 19, className: 'dark-tiles' }).addTo(_detailMap);
            L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#4f6ef7', fillOpacity: 1 }).addTo(_detailMap);
            setTimeout(() => _detailMap && _detailMap.invalidateSize(), 150);
        }
    } catch (e) {
        console.error(e);
        body.innerHTML = '<div class="empty-state">Erro ao carregar a ocorrência</div>';
    }
}

async function deleteOcc(id) {
    if (!confirm('Excluir permanentemente esta ocorrência?')) return;
    try {
        await api(`/api/v1/occurrences/${id}/`, { method:'DELETE' });
        toast('Ocorrência removida');
        loadOccurrences();
    } catch(e) { toast('Erro ao excluir','error'); }
}

// ── USERS ──
let usersPage = 1; const USERS_PER = 12;
async function loadUsers() {
    document.getElementById('users-tbody').innerHTML = '<tr><td colspan="7" class="loading">Carregando...</td></tr>';
    try {
        const r = await api('/api/v1/users/');
        if (!r) return;
        const data = await r.json();
        allUsers = Array.isArray(data) ? data : (data.results || []);
        usersPage = 1;
        renderUsers();
    } catch(e) { toast('Erro ao carregar usuários','error'); }
}

function filterUsers() { usersPage = 1; renderUsers(); }

function renderUsers() {
    const search = (document.getElementById('user-search').value || '').toLowerCase();
    const tf = document.getElementById('user-type-filter').value;
    const filtered = allUsers.filter(u =>
        (!search || (u.username||'').toLowerCase().includes(search) || (u.email||'').toLowerCase().includes(search) || (u.first_name||'').toLowerCase().includes(search)) &&
        (!tf || u.user_type === tf)
    );
    const total = filtered.length;
    const start = (usersPage-1)*USERS_PER;
    const slice = filtered.slice(start, start+USERS_PER);
    const initials = u => {
        const f = (u.first_name || '').trim(), l = (u.last_name || '').trim();
        if (f && l) return (f[0] + l[0]).toUpperCase();
        return (f || u.username || '?').slice(0, 2).toUpperCase();
    };
    const fullName = u => [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username;

    document.getElementById('users-tbody').innerHTML = slice.length
        ? slice.map(u => `<tr>
            <td style="font-family:var(--mono);font-size:11px;color:var(--text3)">#${u.id}</td>
            <td>
                <div style="display:flex;align-items:center;gap:8px">
                    <div class="avatar" style="width:28px;height:28px;font-size:10px">${initials(u)}</div>
                    <div>
                        <div style="font-size:13px">${esc(fullName(u))}</div>
                        <div style="font-size:11px;color:var(--text3);font-family:var(--mono)">@${esc(u.username)}</div>
                    </div>
                </div>
            </td>
            <td style="font-size:12px;color:var(--text2)">${u.email||'—'}</td>
            <td>${tipoBadge(u)}${localDoUsuario(u) ? `<div style="font-size:11px;color:var(--text3);margin-top:3px">${esc(localDoUsuario(u))}</div>` : ''}</td>
            <td><span class="badge ${u.is_active?'badge-active':'badge-inactive'}">${u.is_active?'Ativo':'Inativo'}</span></td>
            <td style="font-size:12px;color:var(--text2)">${fmt(u.created_at)}</td>
            <td>
                <button class="btn btn-ghost btn-sm" onclick="openUserModal(${u.id})">Ver</button>
            </td>
        </tr>`).join('')
        : '<tr><td colspan="7" class="empty-state">Nenhum usuário encontrado</td></tr>';

    const pages = Math.ceil(total/USERS_PER);
    document.getElementById('users-pagination').innerHTML =
        `<span class="pagination-info">${total} usuários — pág. ${usersPage}/${pages||1}</span>
        <div class="pagination-btns">
            <button class="pg-btn" onclick="usersPage=Math.max(1,usersPage-1);renderUsers()">‹</button>
            ${Array.from({length:Math.min(pages,5)},(_,i)=>`<button class="pg-btn${i+1===usersPage?' active':''}" onclick="usersPage=${i+1};renderUsers()">${i+1}</button>`).join('')}
            <button class="pg-btn" onclick="usersPage=Math.min(${pages||1},usersPage+1);renderUsers()">›</button>
        </div>`;
}

function tipoBadge(u, extenso = false) {
    const cls = { admin:'badge-admin', gestor:'badge-prog', equipe_tecnica:'badge-prog' }[u.user_type] || 'badge-citizen';
    const curto = { admin:'Admin', gestor:'Gestor', equipe_tecnica:'Equipe', citizen:'Cidadão' };
    const rotulo = extenso ? (PERFIL_ROTULO[u.user_type] || 'Cidadão') : (curto[u.user_type] || 'Cidadão');
    return `<span class="badge ${cls}">${rotulo}</span>`;
}

function localDoUsuario(u) {
    if (u.user_type !== 'gestor' && u.user_type !== 'equipe_tecnica') return '';
    return [u.setor_nome, u.cidade && u.uf ? `${u.cidade}/${u.uf}` : ''].filter(Boolean).join(' · ');
}

function opcoesSetores(selecionado) {
    return allCats.map(c => `<option value="${c.id}" ${String(c.id) === String(selecionado) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
}

async function garantirSetores() {
    if (allCats.length) return;
    const r = await api('/api/v1/categories/');
    if (!r) return;
    const d = await r.json();
    allCats = Array.isArray(d) ? d : (d.results || []);
}

async function salvarSetorDoUsuario(id) {
    const setor = Number(document.getElementById('user-setor-edit').value);
    try {
        const r = await api(`/api/v1/users/${id}/`, { method:'PATCH', body: JSON.stringify({ setor }) });
        if (!r || !r.ok) { toast('Erro ao salvar o setor', 'error'); return; }
        toast('Setor atualizado');
        closeModal('user-modal');
        loadUsers();
    } catch(e) { toast('Erro de conexão','error'); }
}

// ── Cadastro de gestor público / equipe técnica ──
async function openStaffModal() {
    await garantirSetores();
    document.getElementById('st-setor').innerHTML = opcoesSetores('');
    ['st-cidade','st-uf','st-nome','st-sobrenome','st-username','st-email','st-senha'].forEach(i => { document.getElementById(i).value = ''; });
    document.getElementById('st-tipo').value = 'gestor';
    document.getElementById('st-erro').textContent = '';
    openModal('staff-modal');
}

async function saveStaff() {
    const v = id => document.getElementById(id).value.trim();
    const payload = {
        user_type: v('st-tipo'), setor: Number(document.getElementById('st-setor').value) || null,
        cidade: v('st-cidade'), uf: v('st-uf').toUpperCase(),
        first_name: v('st-nome'), last_name: v('st-sobrenome'),
        username: v('st-username'), email: v('st-email'), password: document.getElementById('st-senha').value,
    };
    const erro = document.getElementById('st-erro');
    erro.textContent = '';
    try {
        const r = await api('/api/v1/users/staff/', { method:'POST', body: JSON.stringify(payload) });
        if (!r) return;
        if (!r.ok) {
            const d = await r.json().catch(() => ({}));
            erro.textContent = Object.entries(d).map(([k, m]) => `${k}: ${[].concat(m).join(' ')}`).join(' · ') || 'Erro ao cadastrar.';
            return;
        }
        closeModal('staff-modal');
        toast('Usuário cadastrado');
        loadUsers();
    } catch(e) { toast('Erro de conexão','error'); }
}

function openUserModal(id) {
    const u = allUsers.find(x => x.id === id);
    if (!u) return;
    document.getElementById('user-modal-title').textContent = (u.first_name||u.username) + ' ' + (u.last_name||'');
    document.getElementById('user-modal-body').innerHTML = `
        <div class="detail-grid">
            <div class="detail-field"><label>Username</label><span>@${u.username}</span></div>
            <div class="detail-field"><label>E-mail</label><span>${u.email||'—'}</span></div>
            <div class="detail-field"><label>Telefone</label><span>${u.phone||'—'}</span></div>
            <div class="detail-field"><label>Tipo</label>${tipoBadge(u, true)}</div>
            ${(u.user_type === 'gestor' || u.user_type === 'equipe_tecnica') ? `
            <div class="detail-field"><label>Cidade</label><span>${esc(u.cidade || '—')}${u.uf ? '/' + esc(u.uf) : ''}</span></div>
            <div class="detail-field" style="grid-column:1/-1"><label>Setor</label>
                <div style="display:flex;gap:8px;align-items:center">
                    <select id="user-setor-edit" style="flex:1">${opcoesSetores(u.setor)}</select>
                    <button class="btn btn-primary btn-sm" onclick="salvarSetorDoUsuario(${u.id})">Salvar setor</button>
                </div>
            </div>` : ''}
            <div class="detail-field"><label>Status</label><span class="badge ${u.is_active?'badge-active':'badge-inactive'}">${u.is_active?'Ativo':'Inativo'}</span></div>
            <div class="detail-field"><label>Cadastro</label><span>${fmt(u.created_at)}</span></div>
            <div class="detail-field" style="grid-column:1/-1"><label>Endereço</label><span>${u.address||'—'}</span></div>
        </div>`;
    document.getElementById('user-delete-btn').onclick = () => deleteUser(id);
    openModal('user-modal');
}

async function deleteUser(id) {
    if (!confirm('Excluir este usuário? Esta ação não pode ser desfeita.')) return;
    try {
        await api(`/api/v1/users/${id}/`, { method:'DELETE' });
        closeModal('user-modal');
        toast('Usuário removido');
        loadUsers();
    } catch(e) { toast('Erro ao excluir','error'); }
}

// ── FEEDBACKS ──
async function loadFeedbacks() {
    document.getElementById('feedback-list').innerHTML = '<div style="grid-column:1/-1" class="loading">Carregando...</div>';
    try {
        const r = await api('/api/v1/feedbacks/');
        if (!r) return;
        const data = await r.json();
        allFeedbacks = Array.isArray(data) ? data : (data.results || []);
        document.getElementById('feedback-count-badge').textContent = allFeedbacks.length || '0';

        if (!allFeedbacks.length) {
            document.getElementById('feedback-list').innerHTML = '<div style="grid-column:1/-1" class="empty-state">Nenhum feedback registrado</div>';
            return;
        }

        document.getElementById('feedback-list').innerHTML = allFeedbacks.map(f => {
            const stars = Array.from({length:5},(_,i)=>`<span class="star${i<f.rating?'':' empty'}">★</span>`).join('');
            return `<div class="feedback-card">
                <div class="feedback-meta">
                    <div class="avatar" style="width:30px;height:30px;font-size:11px">U${f.user}</div>
                    <span class="feedback-user">Usuário #${f.user}</span>
                    <span class="feedback-date">${fmt(f.created_at)}</span>
                </div>
                <div class="feedback-text">"${f.comment}"</div>
                <div class="feedback-footer">
                    <div class="stars">${stars}</div>
                    <span class="feedback-occ">Oc. #${f.occurrence} ${f.resolved?'<span class="badge badge-active" style="font-size:10px">Resolvida</span>':''}</span>
                </div>
            </div>`;
        }).join('');
    } catch(e) { toast('Erro ao carregar feedbacks','error'); }
}

// ── DENÚNCIAS (UC-13) ──
let allDenuncias = [];
let denPage = 1; const DEN_PER = 15;
const DEN_STATUS = { aberta: ['badge-red', 'Aberta'], em_analise: ['badge-yellow', 'Em análise'], resolvida: ['badge-green', 'Resolvida'] };

async function loadDenuncias() {
    document.getElementById('den-tbody').innerHTML = '<tr><td colspan="7" class="loading">Carregando...</td></tr>';
    try {
        const r = await api('/api/v1/denuncias/');
        if (!r) return;
        const data = await r.json();
        allDenuncias = Array.isArray(data) ? data : (data.results || []);
        atualizarBadgeDenuncias();
        denPage = 1;
        renderDenuncias();
    } catch(e) { toast('Erro ao carregar os chamados de suporte', 'error'); }
}

// Contador do menu: só chamados de suporte ainda abertos (aguardando ação).
function atualizarBadgeDenuncias() {
    const abertas = allDenuncias.filter(d => d.status === 'aberta').length;
    const b = document.getElementById('denuncia-count-badge');
    if (!b) return;
    b.textContent = abertas;
    b.style.display = abertas ? '' : 'none';
}

function filterDenuncias() { denPage = 1; renderDenuncias(); }

function renderDenuncias() {
    const q  = document.getElementById('den-search').value.trim().toLowerCase();
    const st = document.getElementById('den-status-filter').value;
    const tp = document.getElementById('den-tipo-filter').value;
    const lista = allDenuncias.filter(d =>
        (!st || d.status === st) &&
        (!tp || d.tipo === tp) &&
        (!q || (d.descricao || '').toLowerCase().includes(q) || (d.autor || '').toLowerCase().includes(q))
    );

    const tbody = document.getElementById('den-tbody');
    const pag = document.getElementById('den-pagination');
    if (!lista.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-state">${allDenuncias.length ? 'Nenhum chamado com esses filtros' : 'Nenhum chamado registrado'}</td></tr>`;
        pag.innerHTML = '';
        return;
    }

    const paginas = Math.ceil(lista.length / DEN_PER);
    if (denPage > paginas) denPage = paginas;
    const fatia = lista.slice((denPage - 1) * DEN_PER, denPage * DEN_PER);

    tbody.innerHTML = fatia.map(d => {
        const cor = d.tipo === 'bug' ? 'badge-open' : 'badge-yellow';
        const occ = d.occurrence
            ? `<a href="#" onclick="event.preventDefault();abrirOcorrenciaDaDenuncia(${d.occurrence})" title="Abrir ocorrência">#${d.occurrence} ${esc(d.occurrence_title || '')}</a>`
            : '<span style="color:var(--text3)">—</span>';
        const opcoes = Object.entries(DEN_STATUS).map(([v, [, rot]]) =>
            `<option value="${v}" ${d.status === v ? 'selected' : ''}>${rot}</option>`).join('');
        return `<tr>
            <td>#${d.id}</td>
            <td><span class="badge ${cor}">${esc(d.tipo_display)}</span></td>
            <td>${esc(d.autor || 'Usuário removido')}</td>
            <td>${occ}</td>
            <td style="max-width:360px;white-space:normal" title="${esc(d.descricao)}">${esc(d.descricao)}</td>
            <td><select class="filter-select" onchange="mudarStatusDenuncia(${d.id}, this)" data-atual="${d.status}">${opcoes}</select></td>
            <td>${fmtDateTime(d.created_at)}</td>
        </tr>`;
    }).join('');

    pag.innerHTML = `<span class="pagination-info">${lista.length} chamados — pág. ${denPage}/${paginas}</span>
        <div class="pagination-btns">
            <button class="pg-btn" onclick="denPage=Math.max(1,denPage-1);renderDenuncias()">‹</button>
            ${Array.from({length:Math.min(paginas,5)},(_,i)=>`<button class="pg-btn${i+1===denPage?' active':''}" onclick="denPage=${i+1};renderDenuncias()">${i+1}</button>`).join('')}
            <button class="pg-btn" onclick="denPage=Math.min(${paginas},denPage+1);renderDenuncias()">›</button>
        </div>`;
}

async function mudarStatusDenuncia(id, select) {
    const novo = select.value;
    const anterior = select.dataset.atual;
    select.disabled = true;
    try {
        const r = await api(`/api/v1/denuncias/${id}/`, { method: 'PATCH', body: JSON.stringify({ status: novo }) });
        if (!r) return;
        if (!r.ok) throw new Error();
        const d = allDenuncias.find(x => x.id === id);
        if (d) { d.status = novo; d.status_display = DEN_STATUS[novo][1]; }
        select.dataset.atual = novo;
        atualizarBadgeDenuncias();
        toast(`Suporte #${id}: ${DEN_STATUS[novo][1]}`);
    } catch {
        select.value = anterior;   // não deixa a tela mostrando um status que o servidor não gravou
        toast('Não foi possível alterar o status', 'error');
    } finally {
        select.disabled = false;
    }
}

function abrirOcorrenciaDaDenuncia(id) {
    showPage('occurrences');
    openOccDetail(id);
}

// ── LOGS ──
let logsPage = 1; const LOGS_PER = 15;
async function loadLogs() {
    document.getElementById('logs-tbody').innerHTML = '<tr><td colspan="7" class="loading">Carregando...</td></tr>';
    try {
        const r = await api('/api/v1/logs/');
        if (!r) return;
        const data = await r.json();
        allLogs = Array.isArray(data) ? data : (data.results || []);
        logsPage = 1;
        renderLogs();
    } catch(e) { toast('Erro ao carregar logs','error'); }
}

function renderLogs() {
    const total = allLogs.length;
    const start = (logsPage-1)*LOGS_PER;
    const slice = allLogs.slice(start, start+LOGS_PER);
    const actionClass = { create:'log-create', update:'log-update', delete:'log-delete', validate:'log-validate', status_change:'log-status', notification_sent:'log-create', notification_failed:'log-delete' };

    document.getElementById('logs-tbody').innerHTML = slice.length
        ? slice.map(l => `<tr>
            <td style="font-family:var(--mono);font-size:11px;color:var(--text3)">#${l.id}</td>
            <td style="font-size:12px;color:var(--text2)">${l.user ? '#'+l.user : '—'}</td>
            <td><span class="log-action ${actionClass[l.action]||''}">${l.action}</span></td>
            <td style="font-family:var(--mono);font-size:12px;color:var(--text2)">${l.model_name}</td>
            <td style="font-family:var(--mono);font-size:12px;color:var(--text3)">${l.object_id}</td>
            <td style="font-family:var(--mono);font-size:11px;color:var(--text3)">${l.ip_address||'—'}</td>
            <td style="font-size:12px;color:var(--text2)">${fmt(l.created_at)}</td>
        </tr>`).join('')
        : '<tr><td colspan="7" class="empty-state">Nenhum log encontrado</td></tr>';

    const pages = Math.ceil(total/LOGS_PER);
    document.getElementById('logs-pagination').innerHTML =
        `<span class="pagination-info">${total} logs — pág. ${logsPage}/${pages||1}</span>
        <div class="pagination-btns">
            <button class="pg-btn" onclick="logsPage=Math.max(1,logsPage-1);renderLogs()">‹</button>
            ${Array.from({length:Math.min(pages,5)},(_,i)=>`<button class="pg-btn${i+1===logsPage?' active':''}" onclick="logsPage=${i+1};renderLogs()">${i+1}</button>`).join('')}
            <button class="pg-btn" onclick="logsPage=Math.min(${pages||1},logsPage+1);renderLogs()">›</button>
        </div>`;
}

// ── CATEGORIES ──
async function loadCategories() {
    document.getElementById('cats-tbody').innerHTML = '<tr><td colspan="6" class="loading">Carregando...</td></tr>';
    try {
        const r = await api('/api/v1/categories/');
        if (!r) return;
        const data = await r.json();
        allCats = Array.isArray(data) ? data : (data.results || []);
        renderCats();
    } catch(e) { toast('Erro ao carregar categorias','error'); }
}

function renderCats() {
    document.getElementById('cats-tbody').innerHTML = allCats.length
        ? allCats.map(c => {
            const subs = c.subcategories || [];
            const chips = subs.length
                ? subs.map(s => `<span class="badge ${s.is_active ? 'badge-active' : 'badge-inactive'}" style="margin:2px 4px 2px 0">${esc(s.name)}</span>`).join('')
                : '<span style="color:var(--text3)">Nenhuma</span>';
            return `<tr>
            <td style="font-family:var(--mono);font-size:11px;color:var(--text3)">#${c.id}</td>
            <td style="font-weight:500">${esc(c.name)}<div style="color:var(--text3);font-size:12px;font-weight:400">${esc(c.description||'')}</div></td>
            <td style="max-width:420px;white-space:normal">${chips}</td>
            <td><span class="badge ${c.is_active?'badge-active':'badge-inactive'}">${c.is_active?'Ativo':'Inativo'}</span></td>
            <td style="font-size:12px;color:var(--text2)">${fmt(c.created_at)}</td>
            <td>
                <div style="display:flex;gap:6px">
                    <button class="btn btn-ghost btn-sm" onclick="openSubModal(${c.id})">Subcategorias</button>
                    <button class="btn btn-ghost btn-sm" onclick="openCatModal(${c.id})">Editar</button>
                    <button class="btn btn-danger btn-sm" onclick="deleteCat(${c.id})">Del</button>
                </div>
            </td>
        </tr>`;
        }).join('')
        : '<tr><td colspan="6" class="empty-state">Nenhum setor</td></tr>';
}

// ── Subcategorias de um setor ──
function openSubModal(catId) {
    document.getElementById('sub-cat-id').value = catId;
    document.getElementById('sub-name').value = '';
    renderSubList();
    openModal('sub-modal');
}

function renderSubList() {
    const cat = allCats.find(c => c.id === Number(document.getElementById('sub-cat-id').value));
    if (!cat) return;
    document.getElementById('sub-modal-title').textContent = `Subcategorias — ${cat.name}`;
    const subs = cat.subcategories || [];
    document.getElementById('sub-list').innerHTML = subs.length ? subs.map(s => `
        <div style="display:flex;align-items:center;gap:8px;padding:6px 10px;background:var(--bg3);border:1px solid var(--border);border-radius:8px">
            <span style="flex:1;${s.is_active ? '' : 'opacity:.55;text-decoration:line-through'}">${esc(s.name)}</span>
            <button class="btn btn-ghost btn-sm" onclick="toggleSub(${s.id}, ${!s.is_active})">${s.is_active ? 'Desativar' : 'Ativar'}</button>
            <button class="btn btn-danger btn-sm" onclick="deleteSub(${s.id})">Del</button>
        </div>`).join('')
        : '<div style="color:var(--text3);font-size:13px">Este setor ainda não tem subcategorias.</div>';
}

async function recarregarSetores() {
    const r = await api('/api/v1/categories/');
    if (!r) return;
    const data = await r.json();
    allCats = Array.isArray(data) ? data : (data.results || []);
    renderCats();
    renderSubList();
}

async function addSub() {
    const catId = Number(document.getElementById('sub-cat-id').value);
    const name = document.getElementById('sub-name').value.trim();
    if (!name) { toast('Informe o nome da subcategoria','error'); return; }
    try {
        const r = await api('/api/v1/categories/subcategories/', { method:'POST', body: JSON.stringify({ category: catId, name }) });
        if (!r || !r.ok) {
            const d = r ? await r.json().catch(() => ({})) : {};
            toast((d.name && d.name[0]) || (d.non_field_errors && d.non_field_errors[0]) || 'Erro ao salvar subcategoria','error');
            return;
        }
        document.getElementById('sub-name').value = '';
        toast('Subcategoria criada');
        await recarregarSetores();
    } catch(e) { toast('Erro de conexão','error'); }
}

async function toggleSub(id, ativa) {
    try {
        const r = await api(`/api/v1/categories/subcategories/${id}/`, { method:'PATCH', body: JSON.stringify({ is_active: ativa }) });
        if (!r || !r.ok) { toast('Erro ao atualizar','error'); return; }
        await recarregarSetores();
    } catch(e) { toast('Erro de conexão','error'); }
}

async function deleteSub(id) {
    if (!confirm('Excluir esta subcategoria? As ocorrências que a usam ficam só com o setor.')) return;
    try {
        await api(`/api/v1/categories/subcategories/${id}/`, { method:'DELETE' });
        toast('Subcategoria removida');
        await recarregarSetores();
    } catch(e) { toast('Erro ao excluir','error'); }
}

function openCatModal(id) {
    const cat = id ? allCats.find(c => c.id === id) : null;
    document.getElementById('cat-modal-title').textContent = cat ? 'Editar setor' : 'Novo setor';
    document.getElementById('cat-id').value = id || '';
    document.getElementById('cat-name').value = cat ? cat.name : '';
    document.getElementById('cat-desc').value = cat ? (cat.description||'') : '';
    document.getElementById('cat-active').value = cat ? String(cat.is_active) : 'true';
    openModal('cat-modal');
}

async function saveCat() {
    const id = document.getElementById('cat-id').value;
    const payload = {
        name: document.getElementById('cat-name').value.trim(),
        description: document.getElementById('cat-desc').value.trim() || null,
        is_active: document.getElementById('cat-active').value === 'true',
    };
    if (!payload.name) { toast('Nome é obrigatório','error'); return; }
    try {
        const r = id
            ? await api(`/api/v1/categories/${id}/`, { method:'PUT', body: JSON.stringify(payload) })
            : await api('/api/v1/categories/', { method:'POST', body: JSON.stringify(payload) });
        if (!r || !r.ok) { toast('Erro ao salvar o setor','error'); return; }
        closeModal('cat-modal');
        toast(id ? 'Setor atualizado' : 'Setor criado');
        loadCategories();
    } catch(e) { toast('Erro de conexão','error'); }
}

async function deleteCat(id) {
    if (!confirm('Excluir este setor e suas subcategorias?')) return;
    try {
        await api(`/api/v1/categories/${id}/`, { method:'DELETE' });
        toast('Setor removido');
        loadCategories();
    } catch(e) { toast('Erro ao excluir','error'); }
}

// ── GLOBAL SEARCH ──
function onGlobalSearch(v) {
    const cur = document.querySelector('.page.active').id.replace('page-','');
    if (cur === 'occurrences') { document.getElementById('occ-search').value = v; filterOcc(); }
    if (cur === 'users') { document.getElementById('user-search').value = v; filterUsers(); }
}

// Aviso de API fora do ar: faixa no topo da área principal (não quebra o layout)
// e troca o "Carregando..." eterno do dashboard por um estado de erro.
function mostrarErroApi() {
    document.getElementById('api-error').classList.add('show');
    const tb = document.getElementById('recent-occ-tbody');
    if (tb) tb.innerHTML = '<tr><td colspan="5" class="empty-state">Sem conexão com a API</td></tr>';
}

// ── INIT ──
async function init() {
    if (!getToken()) { window.location.href = 'landing.html'; return; }

    // Perfil de quem está logado (/users/me/): só administrador, gestor público e equipe técnica entram aqui.
    try {
        const r = await api('/api/v1/users/me/');
        if (!r) return;
        if (r.ok) ME = await r.json();
    } catch(e) {}
    if (!ME) { toast('Não foi possível carregar o seu perfil', 'error'); return; }
    if (!(souAdmin() || souGestor() || souEquipe())) { window.location.replace('index.html'); return; }

    const name = (ME.first_name && ME.last_name) ? `${ME.first_name} ${ME.last_name}` : ME.username;
    document.getElementById('admin-name').textContent = name;
    const av1 = document.getElementById('admin-avatar');
    const av2 = document.getElementById('admin-topbar-avatar');
    if (ME.profile_picture) {
        const src = ME.profile_picture.startsWith('http') ? ME.profile_picture : `${API}${ME.profile_picture}`;
        const imgHtml = `<img src="${esc(src)}" alt="${esc(name)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">`;
        if (av1) av1.innerHTML = imgHtml;
        if (av2) av2.innerHTML = imgHtml;
    } else {
        const initials = name.slice(0,2).toUpperCase();
        if (av1) av1.textContent = initials;
        if (av2) av2.textContent = initials;
    }
    localStorage.setItem('im_user', JSON.stringify(ME));
    if (typeof refreshDrawerUserData === 'function') refreshDrawerUserData();

    aplicarPerfil();
    mostrarDisponibilidade();
    loadDashboard();
    if (!souEquipe()) atualizarContadorTriagem();
    loadNotifications();
    if (!window._notifTimer) window._notifTimer = setInterval(loadNotifications, 60000);
    if (souAdmin()) carregarContadorDenuncias();
}

// Preenche o contador do menu sem precisar abrir a aba.
async function carregarContadorDenuncias() {
    try {
        const r = await api('/api/v1/denuncias/');
        if (!r || !r.ok) return;
        const data = await r.json();
        allDenuncias = Array.isArray(data) ? data : (data.results || []);
        atualizarBadgeDenuncias();
    } catch(e) {}
}

// ============================================================
// NOTIFICAÇÕES (UC-14)
// ============================================================
async function loadNotifications() {
    try {
        const r = await api('/api/v1/notifications/');
        if (!r) return;
        const data = await r.json();
        const notifs = Array.isArray(data) ? data : (data.results || []);
        window._notifCache = notifs;

        const unreadCount = notifs.filter(n => !n.read).length;
        const dot = document.getElementById('notif-dot');
        if (dot) dot.classList.toggle('show', unreadCount > 0);

        renderNotifPanel(notifs);
    } catch(e) {}
}

function renderNotifPanel(notifs) {
    const panel = document.getElementById('notif-panel');
    if (!panel) return;
    if (!notifs.length) {
        panel.innerHTML = '<div class="notif-empty">Nenhuma notificação por enquanto.</div>';
        return;
    }
    panel.innerHTML = notifs.slice(0, 20).map(n => `
        <div class="notif-item ${n.read ? '' : 'unread'}" onclick="markNotifRead(${n.id})">
            <div class="notif-item-title">${esc(n.titulo)}</div>
            <div class="notif-item-msg">${esc(n.mensagem)}</div>
        </div>
    `).join('');
}

function toggleNotifPanel() {
    const panel = document.getElementById('notif-panel');
    if (panel) panel.classList.toggle('show');
}

async function markNotifRead(id) {
    const n = (window._notifCache || []).find(x => x.id === id);
    try {
        await api(`/api/v1/notifications/${id}/read/`, { method: 'POST' });
        loadNotifications();
    } catch(e) {}
    // Aviso de chamado novo: leva direto para a aba Suporte (aceita também o título antigo).
    if (n && /^(Novo chamado de suporte|Nova denúncia)/.test(n.titulo || '')) {
        document.getElementById('notif-panel').classList.remove('show');
        showPage('denuncias');
    }
}

// ============================================================
// MAPA DE OCORRÊNCIAS — RF26
// Cole este bloco no FINAL do seu admin.js
// Dependência: Leaflet.js (adicionada automaticamente no loadMapPage)
// ============================================================

// Tiles do OpenStreetMap (os tiles da CARTO passaram a exigir chave de API)
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

// ── Estado do mapa ──────────────────────────────────────────
let _mapInstance   = null;   // instância Leaflet
let _mapMarkers    = [];     // todos os markers renderizados
let _mapOccData    = [];     // ocorrências com coordenadas válidas
let _catColorMap   = {};     // { category_id: '#hexcolor' }
let _leafletLoaded = false;

// Paleta de cores para categorias (atribuída na ordem de chegada)
const CAT_COLORS = [
    '#4f6ef7', // azul  (accent)
    '#22c55e', // verde
    '#f59e0b', // amarelo
    '#ef4444', // vermelho
    '#a855f7', // roxo
    '#06b6d4', // ciano
    '#f97316', // laranja
    '#ec4899', // rosa
    '#84cc16', // lima
    '#14b8a6', // teal
    '#8b5cf6', // violeta
    '#f43f5e', // rose
];

// ── Rótulos de status ────────────────────────────────────────
const STATUS_LABEL = {
    open:        'Aberta',
    in_progress: 'Em Andamento',
    resolved:    'Resolvida',
    closed:      'Fechada',
};

const IMPORTANCE_LABEL = {
    green:  '🟢 Normal',
    yellow: '🟡 Médio',
    red:    '🔴 Importante',
};

// ── Carrega Leaflet dinamicamente (evita dependência no HTML) ─
function loadLeaflet() {
    return new Promise(resolve => {
        if (_leafletLoaded || window.L) { _leafletLoaded = true; resolve(); return; }

        const css  = document.createElement('link');
        css.rel    = 'stylesheet';
        css.href   = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(css);

        const script  = document.createElement('script');
        script.src    = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.onload = () => { _leafletLoaded = true; resolve(); };
        document.head.appendChild(script);
    });
}

// ── Ponto de entrada: chamado pelo showPage('map') ───────────
async function loadMapPage() {
    await loadLeaflet();

    // Garante que o container está visível antes de inicializar o mapa
    await new Promise(r => setTimeout(r, 50));

    try {
        // Busca ocorrências e categorias em paralelo
        const [rOcc, rCat] = await Promise.all([
            api('/api/v1/occurrences/'),
            api('/api/v1/categories/'),
        ]);

        const occData = await rOcc.json();
        const catData = await rCat.json();
        const allOccs = Array.isArray(occData) ? occData : (occData.results || []);
        const cats    = Array.isArray(catData) ? catData : (catData.results || []);

        // Armazena no cache global (reutiliza se já carregado)
        allCats = cats;

        // Filtra apenas ocorrências com coordenadas válidas
        _mapOccData = allOccs.filter(o =>
            o.latitude  != null && o.latitude  !== '' &&
            o.longitude != null && o.longitude !== '' &&
            !isNaN(parseFloat(o.latitude)) &&
            !isNaN(parseFloat(o.longitude))
        );

        // Atribui uma cor para cada categoria
        cats.forEach((cat, i) => {
            _catColorMap[cat.id] = CAT_COLORS[i % CAT_COLORS.length];
        });

        // Popula o select de categorias
        const catSel = document.getElementById('map-cat-filter');
        catSel.innerHTML = '<option value="">Todas as categorias</option>';
        cats.forEach(cat => {
            const opt = document.createElement('option');
            opt.value       = cat.id;
            opt.textContent = cat.name;
            catSel.appendChild(opt);
        });

        // Renderiza a legenda
        _renderLegend(cats);

        // Inicializa ou reinicializa o mapa
        _initMap();
        _renderMarkers(_mapOccData);

    } catch(e) {
        console.error('[InfraMind Map]', e);
        toast('Erro ao carregar mapa', 'error');
    }
}

// ── Inicializa o mapa Leaflet ────────────────────────────────
function _initMap() {
    const container = document.getElementById('map-container');

    // Destroi instância anterior (evita erro "already initialized")
    if (_mapInstance) {
        _mapInstance.remove();
        _mapInstance = null;
    }

    // Centro padrão: Brasil
    _mapInstance = L.map('map-container', {
        center: [-15.7801, -47.9292],
        zoom: 4,
        zoomControl: true,
    });

    // OpenStreetMap (sem chave de API) com filtro escuro via CSS
    L.tileLayer(OSM_TILES, {
        attribution: OSM_ATTRIBUTION,
        maxZoom: 19,
        className: 'dark-tiles',   // escurece os tiles via CSS (tema dark do admin)
    }).addTo(_mapInstance);
}

// ── Renderiza markers no mapa ────────────────────────────────
function _renderMarkers(occs) {
    if (!_mapInstance) return;

    // Remove markers antigos
    _mapMarkers.forEach(m => _mapInstance.removeLayer(m));
    _mapMarkers = [];

    if (!occs.length) {
        document.getElementById('map-count-label').textContent = '0 ocorrências';
        return;
    }

    const bounds = [];

    occs.forEach(occ => {
        const lat  = parseFloat(occ.latitude);
        const lng  = parseFloat(occ.longitude);
        const color = _catColorMap[occ.category] || '#4f6ef7';

        // SVG circle marker colorido por categoria
        const icon = L.divIcon({
            className: '',
            html: `
                <div style="
                    width:14px;height:14px;
                    border-radius:50%;
                    background:${color};
                    border:2px solid rgba(255,255,255,.35);
                    box-shadow:0 0 6px ${color}88;
                    cursor:pointer;
                "></div>`,
            iconSize:   [14, 14],
            iconAnchor: [7, 7],
        });

        const marker = L.marker([lat, lng], { icon });

        // Popup ao clicar no marker
        marker.on('click', (e) => _showPopup(occ, e.originalEvent));

        marker.addTo(_mapInstance);
        _mapMarkers.push(marker);
        bounds.push([lat, lng]);
    });

    // Ajusta o zoom para mostrar todos os pontos
    if (bounds.length > 0) {
        _mapInstance.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }

    document.getElementById('map-count-label').textContent =
        `${occs.length} ocorrência${occs.length !== 1 ? 's' : ''} no mapa`;
}

// ── Popup de detalhes ────────────────────────────────────────
function _showPopup(occ, mouseEvent) {
    const popup = document.getElementById('map-popup');
    const cat   = allCats.find(c => c.id === occ.category);
    const color = _catColorMap[occ.category] || '#4f6ef7';

    document.getElementById('popup-title').textContent = occ.title;
    document.getElementById('popup-body').innerHTML = `
        <div style="display:flex;align-items:center;gap:6px;">
            <span style="width:10px;height:10px;border-radius:50%;background:${color};flex-shrink:0"></span>
            <span>${cat ? esc(cat.name) : '—'}</span>
        </div>
        <div><span style="color:var(--text3)">Status:</span> ${STATUS_LABEL[occ.status] || occ.status}</div>
        ${occ.address ? `<div><span style="color:var(--text3)">Endereço:</span> ${esc(occ.address)}</div>` : ''}
        ${occ.importance_color ? `<div><span style="color:var(--text3)">Importância:</span> ${IMPORTANCE_LABEL[occ.importance_color] || occ.importance_color}</div>` : ''}
        <div><span style="color:var(--text3)">Validações:</span> ${occ.validation_count || 0}</div>
        <div><span style="color:var(--text3)">Prazo:</span> ${slaBadge(occ)}</div>
        <div><span style="color:var(--text3)">Data:</span> ${fmt(occ.created_at)}</div>
        <button class="btn btn-primary btn-sm" style="margin-top:6px;justify-content:center"
                onclick="document.getElementById('map-popup').style.display='none';openOccDetail(${occ.id})">Ver detalhes</button>
    `;

    // Posiciona o popup perto do clique
    const px = mouseEvent.clientX;
    const py = mouseEvent.clientY;
    const vpW = window.innerWidth;
    const vpH = window.innerHeight;
    popup.style.display = 'block';
    const pw = popup.offsetWidth  || 280;
    const ph = popup.offsetHeight || 160;
    popup.style.left = (px + pw + 20 > vpW ? px - pw - 10 : px + 16) + 'px';
    popup.style.top  = (py + ph + 20 > vpH ? py - ph - 10 : py + 16) + 'px';
}

// Fecha o popup ao clicar fora
document.addEventListener('click', e => {
    const popup = document.getElementById('map-popup');
    if (popup && !popup.contains(e.target) && popup.style.display !== 'none') {
        popup.style.display = 'none';
    }
});

// ── Legenda de categorias ────────────────────────────────────
function _renderLegend(cats) {
    const legend = document.getElementById('map-legend');
    if (!legend) return;
    legend.innerHTML = cats.map(cat => {
        const color = _catColorMap[cat.id] || '#4f6ef7';
        return `
            <div style="display:flex;align-items:center;gap:5px;font-size:12px;color:var(--text2);
                        background:var(--bg3);border:1px solid var(--border);border-radius:6px;
                        padding:3px 8px;cursor:pointer;"
                 onclick="quickFilterByCategory('${cat.id}')"
                 title="Filtrar por ${cat.name}">
                <span style="width:9px;height:9px;border-radius:50%;background:${color};flex-shrink:0"></span>
                ${cat.name}
            </div>`;
    }).join('');
}

// Clique na legenda → filtra direto por aquela categoria
function quickFilterByCategory(catId) {
    document.getElementById('map-cat-filter').value = catId;
    applyMapFilters();
}

// ── Filtros ──────────────────────────────────────────────────
function applyMapFilters() {
    const catFilter    = document.getElementById('map-cat-filter').value;
    const statusFilter = document.getElementById('map-status-filter').value;
    const impFilter    = document.getElementById('map-importance-filter').value;

    const filtered = _mapOccData.filter(o =>
        (!catFilter    || String(o.category)         === String(catFilter)) &&
        (!statusFilter || o.status                   === statusFilter) &&
        (!impFilter    || o.importance_color         === impFilter)
    );

    _renderMarkers(filtered);
}

function resetMapFilters() {
    document.getElementById('map-cat-filter').value        = '';
    document.getElementById('map-status-filter').value     = '';
    document.getElementById('map-importance-filter').value = '';
    _renderMarkers(_mapOccData);
}

init();