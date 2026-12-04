/* A Tribuna do SENAI — versão online conectada ao servidor (/api/*).

   Organização do arquivo:
   1. Dados      — chamadas à API (contas, login, projetos e comunicados)
   2. Visual     — montagem dos cartões do jornal (usado por várias páginas)
   3. Interface  — topo, avisos, modal, contadores e editor de foto
   4. Páginas    — uma função por página (index, categorias, cadastro, enviar, conta, coordenação)
*/

const CH_LOGADA = 'contaLogadaSENAI';
const PERFIS = { aluno: 'Aluno', funcionario: 'Funcionário', coordenacao: 'Coordenação' };
const CATEGORIAS = { desenvolvimento: 'Desenvolvimento de Sistemas', mecatronica: 'Mecatrônica', ti: 'TI' };
const STATUS = { pendente: 'Em análise', publicado: 'Publicado', recusado: 'Recusado' };

const $ = (id) => document.getElementById(id);


/* ========== 1. DADOS (API ONLINE) ========== */

function esc(t) {
    return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function api(caminho, opcoes = {}) {
    const resp = await fetch(caminho, {
        headers: { 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
        ...opcoes
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        return { ok: false, erro: dados.erro || 'Erro ao se comunicar com o servidor.' };
    }
    return dados;
}

/* ----- Contas ----- */
function perfilDe(conta) { return PERFIS[conta.perfil] ? conta.perfil : 'funcionario'; }
function contaLogada() {
    try { return JSON.parse(localStorage.getItem(CH_LOGADA)) ?? null; }
    catch (e) { return null; }
}
function salvarSessao(conta) { localStorage.setItem(CH_LOGADA, JSON.stringify(conta)); }
function sair() { localStorage.removeItem(CH_LOGADA); window.location.href = 'index.html'; }

async function cadastrar(d) {
    const r = await api('/api/cadastro', { method: 'POST', body: JSON.stringify(d) });
    if (r.ok && r.conta) salvarSessao(r.conta);
    return r;
}

async function entrar(email, senha) {
    const r = await api('/api/login', { method: 'POST', body: JSON.stringify({ email, senha }) });
    if (r.ok && r.conta) salvarSessao(r.conta);
    return r;
}

async function excluirConta(email) {
    return api('/api/contas', { method: 'DELETE', body: JSON.stringify({ email }) });
}

/* Redireciona para o cadastro se não houver login (ou se o perfil não for permitido). */
function exigirLogin(perfis) {
    const c = contaLogada();
    if (c && (!perfis || perfis.includes(perfilDe(c)))) return true;
    const aviso = c ? 'coordenacao' : 'login';
    const atual = window.location.pathname.split('/').pop() || 'index.html';
    window.location.replace(`cadastro.html?aviso=${aviso}&next=${encodeURIComponent(atual)}`);
    return false;
}

async function nomesDeProfessores() {
    const r = await api('/api/professores');
    return Array.isArray(r) ? r : [];
}

/* ----- Projetos ----- */
async function lerProjetos(filtro = {}) {
    const params = new URLSearchParams();
    if (filtro.status) params.set('status', filtro.status);
    if (filtro.autorEmail) params.set('autorEmail', filtro.autorEmail);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const r = await api('/api/projetos' + qs);
    return Array.isArray(r) ? r : [];
}

async function listarPorStatus(status) {
    return lerProjetos({ status });
}

async function enviarProjeto(d) {
    const conta = contaLogada();
    if (!conta) throw new Error('É preciso estar cadastrado para enviar um projeto.');
    const r = await api('/api/projetos', {
        method: 'POST',
        body: JSON.stringify({
            ...d,
            autorEmail: conta.email,
            autorNome: conta.nome,
            perfil: perfilDe(conta)
        })
    });
    if (!r.ok) throw new Error(r.erro || 'Não foi possível enviar o projeto.');
    return r.projeto;
}

async function definirStatus(id, status) {
    return api(`/api/projetos/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
    });
}

async function removerProjeto(id) {
    return api(`/api/projetos/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

async function limparProjetos() {
    return api('/api/projetos', { method: 'DELETE' });
}

/* ----- Comunicados da coordenação ----- */
async function comunicados() {
    const r = await api('/api/comunicados');
    return Array.isArray(r) ? r : [];
}

async function publicarComunicado(titulo, texto) {
    return api('/api/comunicados', { method: 'POST', body: JSON.stringify({ titulo, texto }) });
}

async function removerComunicado(id) {
    return api(`/api/comunicados/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

function embaralhar(lista) {
    const a = lista.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}


/* ========== 2. VISUAL DO JORNAL ========== */

const VARIANTES = ['var-subcolunas', 'var-tabloide', 'var-lateral', 'var-vermelha'];
const ROTULOS = {
    aluno: { texto: 'PROJETO ESTUDANTIL', prefixo: 'Autores:' },
    funcionario: { texto: 'INICIATIVA DE FUNCIONÁRIO', prefixo: 'Colaborador(es):' },
    coordenacao: { texto: 'PROJETO DA COORDENAÇÃO', prefixo: 'Responsável:' }
};
const LEGENDA_FOTO = 'Registro enviado para a redação.';

function resumir(texto, max) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
    if (limpo.length <= max) return limpo;
    const corte = limpo.slice(0, max), espaco = corte.lastIndexOf(' ');
    return (espaco > max * 0.6 ? corte.slice(0, espaco) : corte) + '...';
}

function dividirTexto(texto) {
    const t = (texto || '').trim();
    if (t.length < 150) return [t, ''];
    const meio = Math.floor(t.length / 2);
    let p = t.indexOf(' ', meio);
    if (p === -1) p = t.lastIndexOf(' ', meio);
    return p === -1 ? [t.slice(0, meio), t.slice(meio)] : [t.slice(0, p), t.slice(p + 1)];
}

function dadosArtigo(p) {
    const cat = ROTULOS[p.perfil] || ROTULOS.aluno;
    const autores = esc(resumir(p.autores, 60)), sub = esc(resumir(p.subinfo || CATEGORIAS[p.categoria] || '', 95));
    const professor = p.professor ? `<br>Professor responsável: ${esc(resumir(p.professor, 60))}` : '';
    return {
        cat, perfil: ROTULOS[p.perfil] ? p.perfil : 'aluno',
        titulo: esc(resumir(p.titulo, 65)), desc: esc(resumir(p.descricao, 420)),
        meta: `${cat.prefixo} ${autores} • ${sub}${professor}`
    };
}

function foto(p, titulo, legenda = LEGENDA_FOTO) {
    return p.imagem ? `<div class="foto-projeto"><img src="${esc(p.imagem)}" alt="${titulo}"><div class="legenda">${legenda}</div></div>` : '';
}

function tag(d) { return `<span class="tag-categoria ${d.perfil}">${d.cat.texto}</span>`; }

function artigoColuna(p, variante, extra = '') {
    const d = dadosArtigo(p), [parte1, parte2] = dividirTexto(d.desc), imagem = foto(p, d.titulo);
    const cabecalho = variante === 'var-tabloide'
        ? `<div class="cabecalho-invertido">${tag(d)}<h2>${d.titulo}</h2></div>`
        : `${tag(d)}<h2>${d.titulo}</h2>`;
    let corpo = `${imagem}<p class="paragrafo-jornal">${d.desc}</p>`;
    if (variante === 'var-subcolunas') corpo = `${imagem}<div class="texto-subcolunas"><p class="capitular-jornal">${d.desc}</p></div>`;
    if (variante === 'var-lateral') corpo = p.imagem
        ? `<div class="miolo-lateral-foto">${imagem}<p class="paragrafo-jornal">${d.desc}</p></div>`
        : `<div class="citacao-destaque">“${parte1}”</div>${parte2 ? `<p class="paragrafo-jornal">${parte2}</p>` : ''}`;
    return `<div class="celula-coluna"><article class="artigo-jornal ${variante}">${cabecalho}
        <div class="meta-autor">${d.meta}</div>${corpo}
        <div class="rodape-card-jornal"><span>A Tribuna do SENAI</span><span>${esc(p.data || 'Edição 2026')}</span></div>${extra}</article></div>`;
}

function preencherMosaico(el, lista) {
    el.className = 'mosaico';
    let melhor = null, menorDiferenca = Infinity;
    for (let tentativa = 0; tentativa < 8 && menorDiferenca > 60; tentativa++) {
        el.innerHTML = '<div class="coluna-mosaico"></div><div class="coluna-mosaico"></div>';
        const [esquerda, direita] = el.children, estilos = embaralhar(VARIANTES);
        embaralhar(lista).forEach((p, i) => {
            const menor = esquerda.offsetHeight <= direita.offsetHeight ? esquerda : direita;
            menor.insertAdjacentHTML('beforeend', artigoColuna(p, estilos[i % estilos.length]));
        });
        const diferenca = Math.abs(esquerda.offsetHeight - direita.offsetHeight);
        if (diferenca < menorDiferenca) { menorDiferenca = diferenca; melhor = el.innerHTML; }
    }
    el.innerHTML = melhor;
}

function grade(lista, extraDe) {
    return `<div class="grade-artigos">${lista.map((p, i) => artigoColuna(p, VARIANTES[i % 4], extraDe ? extraDe(p) : '')).join('')}</div>`;
}

function faixa(titulo, selo, acoes = '') {
    return `<div class="faixa-comunidade"><h3>${titulo}</h3><div class="acoes-edicao-extra">${acoes}${selo !== undefined ? `<span class="selo-contagem">${selo}</span>` : ''}</div></div>`;
}


/* ========== 3. INTERFACE COMUM ========== */

function montarTopo() {
    const el = $('topo');
    if (!el) return;
    const pagina = document.body.dataset.pagina, subtitulo = document.body.dataset.sub || '';
    const c = contaLogada();
    const acoes = c
        ? `<span>Olá, ${esc(c.nome.split(' ')[0])} (${PERFIS[perfilDe(c)]})</span>
           ${perfilDe(c) === 'coordenacao' ? '<a href="coordenacao.html">Painel</a>' : ''}
           <a href="conta.html">Minha Conta</a><a href="#" id="btnSair">Sair</a>`
        : '<a href="cadastro.html">Cadastro / Entrar</a>';
    const link = (arquivo, id, texto) => `<a href="${arquivo}" class="${pagina === id ? 'ativo' : ''}">${texto}</a>`;
    el.innerHTML = `
        <div class="intro"><span class="date">Edição Especial • 2026 • Desde 2026</span><div class="acoes">${acoes}</div></div>
        <div class="header"><div class="title"><span class="word left">A TRIBUNA</span>
            <div class="square"><img src="JDDS.jpeg" alt="Logo SENAI"></div><span class="word right">DO SENAI</span></div></div>
        <div class="subtitulo-jornal">${esc(subtitulo)}</div>
        <nav>${link('index.html', 'index', 'Capa do Dia')}${link('enviar.html', 'enviar', 'Enviar Projeto')}${link('sobre.html', 'sobre', 'Sobre o Jornal')}${link('categorias.html', 'categorias', 'Categorias')}</nav>`;
    const sairBtn = $('btnSair');
    if (sairBtn) sairBtn.onclick = (e) => { e.preventDefault(); sair(); };
}

function mostrarModal(titulo, texto, rotulo, destino) {
    const m = document.createElement('div');
    m.className = 'modal-overlay';
    m.innerHTML = `<div class="modal-content"><h3>${esc(titulo)}</h3><p>${esc(texto)}</p><button class="modal-btn">${esc(rotulo)}</button></div>`;
    m.querySelector('button').onclick = () => { window.location.href = destino; };
    document.body.appendChild(m);
}

function mostrarAlerta(msg, campo) {
    const a = $('alerta');
    a.textContent = msg;
    a.style.display = 'block';
    a.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (campo) {
        campo.classList.add('campo-erro');
        campo.addEventListener('input', () => campo.classList.remove('campo-erro'), { once: true });
        campo.focus({ preventScroll: true });
    }
}

function atualizarContador(campo, contador, min, max) {
    const tam = campo.value.replace(/\s+/g, ' ').trim().length;
    contador.innerHTML = `<span>Mínimo ${min} • máximo ${max}</span><span>${tam} / ${max}</span>`;
    contador.classList.toggle('invalido', tam > 0 && tam < min);
    contador.classList.toggle('valido', tam >= min && tam <= max);
}

function ativarParallaxFotos() {
    document.querySelectorAll('.news-img').forEach((bg) => {
        bg.addEventListener('mousemove', (e) => { bg.style.backgroundPositionX = `calc(50% + ${e.offsetX * -1 / 25}px)`; });
        bg.addEventListener('mouseleave', () => { bg.style.backgroundPositionX = 'center'; });
    });
}

async function listaComunicados(id, comRemover) {
    const el = $(id);
    const lista = (await comunicados()).slice().reverse();
    el.innerHTML = lista.length
        ? lista.map((c) => `<div class="aviso"><strong>${esc(c.titulo)}</strong>${c.data ? `<span class="aviso-data">${esc(c.data)}</span>` : ''}
            <p>${esc(c.texto)}</p>${comRemover ? `<button class="btn-mini" data-rem="${c.id}">Remover</button>` : ''}</div>`).join('')
        : '<p class="vazio-msg">Nenhum comunicado.</p>';
    el.querySelectorAll('[data-rem]').forEach((b) => b.onclick = async () => {
        await removerComunicado(b.dataset.rem);
        await listaComunicados(id, true);
    });
    return lista;
}

/* ----- Editor da foto do projeto ----- */
function criarEditorFoto() {
    const tela = $('fotoTela'), zoom = $('fotoZoom'), arquivo = $('foto');
    const exemplo = new Image();
    const estado = { img: exemplo, cx: 0.5, cy: 0.5, propria: false };

    function recorte(w, h) {
        const iw = estado.img.naturalWidth, ih = estado.img.naturalHeight;
        const escala = Math.max(w / iw, h / ih) * zoom.value;
        const vw = w / escala, vh = h / escala;
        estado.cx = Math.min(Math.max(estado.cx, vw / 2 / iw), 1 - vw / 2 / iw);
        estado.cy = Math.min(Math.max(estado.cy, vh / 2 / ih), 1 - vh / 2 / ih);
        return { escala, iw, ih, vw, vh, sx: estado.cx * iw - vw / 2, sy: estado.cy * ih - vh / 2 };
    }
    function pintar(canvas) {
        if (!estado.img.naturalWidth) return;
        const r = recorte(canvas.width, canvas.height);
        canvas.getContext('2d').drawImage(estado.img, r.sx, r.sy, r.vw, r.vh, 0, 0, canvas.width, canvas.height);
    }
    function desenhar() {
        pintar(tela);
        $('fotoSelo').hidden = estado.propria;
        $('fotoRemover').hidden = !estado.propria;
        $('fotoDica').textContent = estado.propria
            ? 'Arraste a foto (ou use as setas do teclado) e ajuste o zoom até ficar bom. O jornal mostra exatamente este enquadramento.'
            : 'Este é um exemplo de como a foto aparece no jornal. Escolha a sua foto e ajuste o enquadramento.';
    }
    function centralizar() { estado.cx = estado.cy = 0.5; zoom.value = 1; desenhar(); }
    function mover(dx, dy) {
        const k = tela.width / tela.getBoundingClientRect().width, r = recorte(tela.width, tela.height);
        estado.cx -= (dx * k) / r.escala / r.iw;
        estado.cy -= (dy * k) / r.escala / r.ih;
        desenhar();
    }

    exemplo.onload = desenhar;
    exemplo.src = 'exemplo-projeto.svg';
    zoom.oninput = desenhar;
    $('fotoCentralizar').onclick = centralizar;
    $('fotoRemover').onclick = () => { estado.img = exemplo; estado.propria = false; arquivo.value = ''; centralizar(); };

    arquivo.onchange = () => {
        if (!arquivo.files[0]) return;
        const leitor = new FileReader();
        leitor.onload = () => {
            const img = new Image();
            img.onload = () => { estado.img = img; estado.propria = true; centralizar(); };
            img.onerror = () => mostrarAlerta('Não foi possível ler essa imagem. Tente outro arquivo.');
            img.src = leitor.result;
        };
        leitor.readAsDataURL(arquivo.files[0]);
    };

    let arrasto = null;
    tela.onpointerdown = (e) => { arrasto = { x: e.clientX, y: e.clientY }; tela.setPointerCapture(e.pointerId); };
    tela.onpointermove = (e) => {
        if (!arrasto) return;
        mover(e.clientX - arrasto.x, e.clientY - arrasto.y);
        arrasto = { x: e.clientX, y: e.clientY };
    };
    tela.onpointerup = tela.onpointercancel = () => { arrasto = null; };
    tela.onkeydown = (e) => {
        const passo = { ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[e.key];
        if (passo) { e.preventDefault(); mover(...passo); }
    };

    return {
        exportar() {
            if (!estado.propria) return null;
            const saida = document.createElement('canvas');
            saida.width = 800; saida.height = 400;
            pintar(saida);
            return saida.toDataURL('image/jpeg', 0.75);
        }
    };
}


/* ========== 4. PÁGINAS ========== */

async function paginaIndex() {
    const listaAv = await listaComunicados('comunicados', false);
    $('quadroComunicados').hidden = !listaAv.length;

    const secao = $('secao-novos-projetos');
    let projetosCache = [];

    const renderizar = () => {
        secao.innerHTML = faixa('Edição Extra: Projetos da Comunidade', `${projetosCache.length} ${projetosCache.length === 1 ? 'Publicação' : 'Publicações'}`,
                '<a class="btn-mini ok" href="enviar.html">+ Enviar projeto</a><button type="button" class="btn-mini" id="btnEmbaralhar">↻ Embaralhar</button>') +
            (projetosCache.length ? '<div id="mosaico"></div>' : '<p class="vazio-msg">Nenhum projeto publicado ainda. Cadastre-se e envie o seu!</p>');
        if (projetosCache.length) preencherMosaico($('mosaico'), projetosCache);
        $('btnEmbaralhar').onclick = renderizar;
    };

    const carregar = async () => {
        projetosCache = await listarPorStatus('publicado');
        renderizar();
    };

    $('btnLimpar').onclick = async () => {
        if (confirm('Apagar todos os projetos para reiniciar a demonstração?')) {
            await limparProjetos();
            await carregar();
        }
    };

    await carregar();
    ativarParallaxFotos();
}

async function paginaCategorias() {
    let categoria = new URLSearchParams(location.search).get('cat');
    if (categoria !== 'todos' && !CATEGORIAS[categoria]) categoria = 'todos';
    const todos = (await listarPorStatus('publicado')).reverse();

    const desenhar = () => {
        const busca = $('busca').value.trim().toLowerCase();
        $('abas').innerHTML = [['todos', 'Todos'], ...Object.entries(CATEGORIAS)].map(([chave, nome]) => {
            const qtd = chave === 'todos' ? todos.length : todos.filter((p) => p.categoria === chave).length;
            return `<button type="button" class="btn-categoria ${chave === categoria ? 'ativa' : ''}" data-cat="${chave}">${nome} (${qtd})</button>`;
        }).join('');
        $('abas').querySelectorAll('button').forEach((b) => b.onclick = () => { categoria = b.dataset.cat; desenhar(); });
        const achados = todos.filter((p) => (categoria === 'todos' || p.categoria === categoria)
            && `${p.titulo} ${p.autores} ${p.descricao}`.toLowerCase().includes(busca));
        $('lista').innerHTML = achados.length ? grade(achados) : '<p class="vazio-msg">Nenhum projeto encontrado.</p>';
    };

    $('busca').oninput = desenhar;
    desenhar();
}

function paginaCadastro() {
    const params = new URLSearchParams(location.search);
    const formCadastro = $('formCadastro'), formLogin = $('formLogin');
    const avisos = { login: 'Entre ou crie uma conta para continuar.', coordenacao: 'Esta área é exclusiva da coordenação. Entre com uma conta de coordenação.' };
    const destinos = ['enviar.html', 'coordenacao.html', 'conta.html'];
    const proxima = destinos.includes(params.get('next')) ? params.get('next') : 'conta.html';

    function mostrarAba(aba) {
        formCadastro.style.display = aba === 'cadastro' ? 'block' : 'none';
        formLogin.style.display = aba === 'login' ? 'block' : 'none';
        $('abaCadastro').classList.toggle('ativa', aba === 'cadastro');
        $('abaLogin').classList.toggle('ativa', aba === 'login');
        $('alerta').style.display = 'none';
    }
    $('abaCadastro').onclick = () => mostrarAba('cadastro');
    $('abaLogin').onclick = () => mostrarAba('login');
    if (params.get('aviso') === 'coordenacao') mostrarAba('login');
    if (avisos[params.get('aviso')]) mostrarAlerta(avisos[params.get('aviso')]);

    const rotulosVinculo = { aluno: 'Curso / Turma', funcionario: 'Setor / Cargo', coordenacao: 'Setor / Cargo' };
    const perfil = () => formCadastro.querySelector('[name=perfil]:checked').value;
    const atualizarPerfil = () => {
        $('campoCoord').style.display = perfil() === 'coordenacao' ? 'block' : 'none';
        $('rotuloVinculo').textContent = rotulosVinculo[perfil()] + ':';
    };
    formCadastro.querySelectorAll('[name=perfil]').forEach((r) => r.onchange = atualizarPerfil);
    atualizarPerfil();

    formCadastro.onsubmit = async (e) => {
        e.preventDefault();
        if (formCadastro.senha.value !== formCadastro.confirmar.value) return mostrarAlerta('As senhas não conferem.', formCadastro.confirmar);
        const btn = formCadastro.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
            const r = await cadastrar({
                nome: formCadastro.nome.value, email: formCadastro.email.value, perfil: perfil(), vinculo: formCadastro.vinculo.value,
                senha: formCadastro.senha.value, senhaCoord: formCadastro.senhaCoord.value
            });
            if (!r.ok) return mostrarAlerta(r.erro);
            mostrarModal('Cadastro concluído!', 'Sua conta já está ativa.', 'CONTINUAR', proxima);
        } finally {
            btn.disabled = false;
        }
    };

    formLogin.onsubmit = async (e) => {
        e.preventDefault();
        const btn = formLogin.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
            const r = await entrar(formLogin.email.value, formLogin.senha.value);
            if (!r.ok) return mostrarAlerta(r.erro);
            window.location.href = proxima;
        } finally {
            btn.disabled = false;
        }
    };
}

async function paginaEnviar() {
    if (!exigirLogin()) return;
    const conta = contaLogada(), f = $('formProjeto'), ehAluno = perfilDe(conta) === 'aluno';
    $('enviandoComo').textContent = `Enviando como ${conta.nome} (${PERFIS[perfilDe(conta)]})`;
    f.autores.value = conta.nome;
    f.subinfo.value = conta.vinculo || '';

    $('campoProfessor').hidden = !ehAluno;
    const profs = await nomesDeProfessores();
    $('listaProfessores').innerHTML = profs.map((n) => `<option value="${esc(n)}">`).join('');

    const editorFoto = criarEditorFoto();

    const regras = [['titulo', 'contadorTitulo', 15, 65], ['descricao', 'contadorDescricao', 220, 420],
                    ['autores', 'contadorAutores', 5, 60], ['subinfo', 'contadorSub', 5, 50]];
    if (ehAluno) regras.push(['professor', 'contadorProfessor', 5, 60]);
    for (const [campo, contador, min, max] of regras) {
        f[campo].oninput = () => atualizarContador(f[campo], $(contador), min, max);
        atualizarContador(f[campo], $(contador), min, max);
    }

    f.onsubmit = async (e) => {
        e.preventDefault();
        for (const [campo, , min, max] of regras) {
            const n = f[campo].value.replace(/\s+/g, ' ').trim().length;
            if (n < min || n > max) {
                const nome = f[campo].dataset.nome;
                return mostrarAlerta(n === 0 ? `Preencha o campo "${nome}".` : `"${nome}" precisa ter entre ${min} e ${max} caracteres (agora: ${n}).`, f[campo]);
            }
        }
        const btn = f.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
            const p = await enviarProjeto({
                titulo: f.titulo.value.trim(), autores: f.autores.value.trim(), subinfo: f.subinfo.value.trim(),
                descricao: f.descricao.value.trim(), categoria: f.categoria.value,
                professor: ehAluno ? f.professor.value : '', imagem: editorFoto.exportar()
            });
            const publicado = p.status === 'publicado';
            mostrarModal(publicado ? 'Extra! Matéria publicada!' : 'Matéria enviada!',
                publicado ? 'Seu projeto já está no mural da Capa do Dia.' : 'Seu projeto foi enviado para a coordenação, que vai analisar antes de publicar. Acompanhe em Minha Conta.',
                'CONTINUAR', publicado ? 'index.html' : 'conta.html');
        } catch (err) {
            mostrarAlerta(err.message);
        } finally {
            btn.disabled = false;
        }
    };
}

async function paginaConta() {
    if (!exigirLogin()) return;
    const c = contaLogada(), perfil = perfilDe(c);
    const meus = (await lerProjetos({ autorEmail: c.email })).reverse();
    $('conteudo').innerHTML = `
        <div class="cartao-conta"><span class="tag-categoria ${perfil}">${PERFIS[perfil]}</span><h2>${esc(c.nome)}</h2>
            <p>${esc(c.email)}${c.vinculo ? ' • ' + esc(c.vinculo) : ''}</p>
            <div class="acoes-card"><button class="btn-mini" id="btnSairConta">Sair</button><button class="btn-mini" id="btnExcluir">Excluir conta</button></div></div>
        ${faixa('Meus projetos', meus.length)}
        ${meus.length ? grade(meus, (p) => `<p class="status ${p.status}">${STATUS[p.status]}</p>`) : '<p class="vazio-msg">Você ainda não enviou projetos.</p>'}`;
    $('btnSairConta').onclick = sair;
    $('btnExcluir').onclick = async () => {
        if (!confirm('Excluir sua conta? Seus projetos continuam no jornal.')) return;
        await excluirConta(c.email);
        sair();
    };
}

async function paginaCoordenacao() {
    if (!exigirLogin(['coordenacao'])) return;

    function bloco(id, titulo, lista, botoes, vazio) {
        const extra = (p) => `<p class="meta-autor">Enviado por ${esc(p.autorNome || '')} (${PERFIS[p.perfil] || 'Aluno'})</p><div class="acoes-card">${botoes(p)}</div>`;
        $(id).innerHTML = faixa(titulo, lista.length) + (lista.length ? grade(lista, extra) : `<p class="vazio-msg">${vazio}</p>`);
    }

    const desenhar = async () => {
        const todos = await lerProjetos();
        const porStatus = (s) => todos.filter((p) => p.status === s).reverse();
        const pendentes = porStatus('pendente');
        const publicados = porStatus('publicado');
        const recusados = porStatus('recusado');

        $('metricas').innerHTML = Object.keys(STATUS)
            .map((s) => `<div class="card-metrica"><strong>${todos.filter((p) => p.status === s).length}</strong><span>${STATUS[s]}</span></div>`).join('');

        bloco('filaPendentes', 'Aguardando análise', pendentes,
            (p) => `<button class="btn-mini ok" data-id="${p.id}" data-st="publicado">Publicar</button><button class="btn-mini" data-id="${p.id}" data-st="recusado">Recusar</button>`,
            'Nenhum projeto aguardando análise.');
        bloco('listaPublicados', 'Publicados', publicados,
            (p) => `<button class="btn-mini" data-id="${p.id}" data-rem="1">Remover</button>`,
            'Nada publicado ainda.');
        bloco('listaRecusados', 'Recusados', recusados,
            (p) => `<button class="btn-mini" data-id="${p.id}" data-st="pendente">Reanalisar</button>`,
            'Nenhum projeto recusado.');

        document.querySelectorAll('[data-st]').forEach((b) => b.onclick = async () => {
            await definirStatus(b.dataset.id, b.dataset.st);
            await desenhar();
        });
        document.querySelectorAll('[data-id][data-rem]').forEach((b) => b.onclick = async () => {
            if (confirm('Remover este projeto do jornal?')) {
                await removerProjeto(b.dataset.id);
                await desenhar();
            }
        });
    };

    await desenhar();
    await listaComunicados('listaComunicados', true);

    $('formComunicado').onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        await publicarComunicado(f.titulo.value.trim(), f.texto.value.trim());
        f.reset();
        await listaComunicados('listaComunicados', true);
    };
}

const PAGINAS = { index: paginaIndex, categorias: paginaCategorias, cadastro: paginaCadastro, enviar: paginaEnviar, conta: paginaConta, coordenacao: paginaCoordenacao };

document.addEventListener('DOMContentLoaded', () => {
    montarTopo();
    const pagina = PAGINAS[document.body.dataset.pagina];
    if (pagina) pagina();
});
