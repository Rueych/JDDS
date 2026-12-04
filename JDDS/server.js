const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const SENHA_COORDENACAO = process.env.SENHA_COORDENACAO || '1234';
const DADOS_PATH = path.join(__dirname, 'dados.json');

const PERFIS = { aluno: 'Aluno', funcionario: 'Funcionário', coordenacao: 'Coordenação' };
const CATEGORIAS = { desenvolvimento: 'Desenvolvimento de Sistemas', mecatronica: 'Mecatrônica', ti: 'TI' };
const STATUS_VALIDOS = new Set(['pendente', 'publicado', 'recusado']);

const ESTADO_INICIAL = {
    contas: [],
    projetos: [],
    comunicados: [
        {
            id: 1,
            titulo: 'Inscrições abertas',
            texto: 'Envie seu projeto pela aba "Enviar Projeto". A coordenação analisa antes de publicar.',
            data: ''
        }
    ]
};

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Persistência (PostgreSQL via DATABASE_URL ou arquivo dados.json) ----------
let pool = null;
let estado = structuredClone(ESTADO_INICIAL);
let filaGravacao = Promise.resolve();

function perfilDe(conta) {
    return PERFIS[conta && conta.perfil] ? conta.perfil : 'funcionario';
}

function semSenha(conta) {
    return {
        nome: conta.nome,
        email: conta.email,
        perfil: perfilDe(conta),
        vinculo: conta.vinculo || ''
    };
}

async function inicializarBanco() {
    if (process.env.DATABASE_URL) {
        const { Pool } = require('pg');
        const usarSsl = !process.env.DATABASE_URL.includes('localhost') && !process.env.DATABASE_URL.includes('127.0.0.1');
        pool = new Pool({
            connectionString: process.env.DATABASE_URL,
            ssl: usarSsl ? { rejectUnauthorized: false } : false
        });
        await pool.query(`
            CREATE TABLE IF NOT EXISTS tribuna_dados (
                chave TEXT PRIMARY KEY,
                valor JSONB NOT NULL
            )
        `);
        const res = await pool.query('SELECT valor FROM tribuna_dados WHERE chave = $1', ['estado']);
        if (res.rows.length > 0 && res.rows[0].valor) {
            estado = { ...structuredClone(ESTADO_INICIAL), ...res.rows[0].valor };
        } else {
            await pool.query(
                'INSERT INTO tribuna_dados (chave, valor) VALUES ($1, $2) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor',
                ['estado', JSON.stringify(estado)]
            );
        }
        console.log('Banco de dados conectado: PostgreSQL (dados persistentes).');
    } else {
        if (fs.existsSync(DADOS_PATH)) {
            try {
                const lido = JSON.parse(fs.readFileSync(DADOS_PATH, 'utf-8'));
                estado = { ...structuredClone(ESTADO_INICIAL), ...lido };
            } catch (err) {
                console.error('Erro ao ler dados.json, iniciando com padrão:', err.message);
            }
        } else {
            fs.writeFileSync(DADOS_PATH, JSON.stringify(estado, null, 2), 'utf-8');
        }
        console.log('Armazenamento local ativo: dados.json (adicione DATABASE_URL para persistência permanente em PostgreSQL).');
    }
}

function salvarEstado() {
    const snapshot = JSON.stringify(estado);
    filaGravacao = filaGravacao.then(async () => {
        if (pool) {
            await pool.query(
                'INSERT INTO tribuna_dados (chave, valor) VALUES ($1, $2) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor',
                ['estado', snapshot]
            );
        } else {
            await fs.promises.writeFile(DADOS_PATH, JSON.stringify(estado, null, 2), 'utf-8');
        }
    }).catch((err) => {
        console.error('Erro ao salvar dados:', err);
    });
    return filaGravacao;
}

// ---------- Rotas da API ----------

app.get('/api/saude', (req, res) => {
    res.json({ ok: true, banco: pool ? 'postgresql' : 'json' });
});

// Contas
app.post('/api/cadastro', async (req, res) => {
    const d = req.body || {};
    const nome = String(d.nome || '').trim();
    const email = String(d.email || '').trim().toLowerCase();
    const perfil = String(d.perfil || '');
    const senha = String(d.senha || '');
    const senhaCoord = String(d.senhaCoord || '');
    const vinculo = String(d.vinculo || '').trim();

    if (nome.length < 3) return res.status(400).json({ ok: false, erro: 'Informe seu nome completo.' });
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ ok: false, erro: 'Informe um e-mail válido.' });
    if (!PERFIS[perfil]) return res.status(400).json({ ok: false, erro: 'Escolha aluno, funcionário ou coordenação.' });
    if (senha.length < 6) return res.status(400).json({ ok: false, erro: 'A senha precisa ter pelo menos 6 caracteres.' });
    if (perfil === 'coordenacao' && senhaCoord !== SENHA_COORDENACAO) {
        return res.status(403).json({ ok: false, erro: 'Senha da coordenação incorreta.' });
    }
    if (estado.contas.some((c) => c.email === email)) {
        return res.status(409).json({ ok: false, erro: 'Este e-mail já está cadastrado. Use a aba Entrar.' });
    }

    const conta = { nome, email, senha, perfil, vinculo };
    estado.contas.push(conta);
    await salvarEstado();
    res.status(201).json({ ok: true, conta: semSenha(conta) });
});

app.post('/api/login', (req, res) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();
    const senha = String((req.body && req.body.senha) || '');
    const conta = estado.contas.find((c) => c.email === email && c.senha === senha);
    if (!conta) return res.status(401).json({ ok: false, erro: 'E-mail ou senha incorretos.' });
    res.json({ ok: true, conta: semSenha(conta) });
});

app.delete('/api/contas', async (req, res) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ ok: false, erro: 'E-mail não informado.' });
    estado.contas = estado.contas.filter((c) => c.email !== email);
    await salvarEstado();
    res.json({ ok: true });
});

app.get('/api/professores', (req, res) => {
    const nomes = estado.contas
        .filter((c) => perfilDe(c) !== 'aluno')
        .map((c) => c.nome);
    res.json(nomes);
});

// Projetos
app.get('/api/projetos', (req, res) => {
    const { status, autorEmail } = req.query;
    let lista = estado.projetos;
    if (status) lista = lista.filter((p) => p.status === status);
    if (autorEmail) lista = lista.filter((p) => p.autorEmail === String(autorEmail).toLowerCase());
    res.json(lista);
});

app.post('/api/projetos', async (req, res) => {
    const d = req.body || {};
    const autorEmail = String(d.autorEmail || '').trim().toLowerCase();
    const conta = estado.contas.find((c) => c.email === autorEmail);

    const perfil = conta ? perfilDe(conta) : (PERFIS[d.perfil] ? d.perfil : 'aluno');
    const autorNome = conta ? conta.nome : String(d.autorNome || d.autores || '').trim();
    const professor = String(d.professor || '').trim();

    if (!autorEmail) return res.status(401).json({ ok: false, erro: 'É preciso estar cadastrado para enviar um projeto.' });
    if (perfil === 'aluno' && professor.length < 5) {
        return res.status(400).json({ ok: false, erro: 'Informe o professor que autorizou ou ajudou na publicação.' });
    }

    const projeto = {
        id: Date.now() + '-' + Math.floor(Math.random() * 1000),
        titulo: String(d.titulo || '').trim(),
        autores: String(d.autores || '').trim(),
        subinfo: String(d.subinfo || '').trim(),
        descricao: String(d.descricao || '').trim(),
        categoria: CATEGORIAS[d.categoria] ? d.categoria : 'desenvolvimento',
        imagem: d.imagem || null,
        professor,
        autorEmail,
        autorNome,
        perfil,
        status: perfil === 'coordenacao' ? 'publicado' : 'pendente',
        data: new Date().toLocaleDateString('pt-BR')
    };

    estado.projetos.push(projeto);
    await salvarEstado();
    res.status(201).json({ ok: true, projeto });
});

app.patch('/api/projetos/:id', async (req, res) => {
    const { id } = req.params;
    const status = String((req.body && req.body.status) || '');
    if (!STATUS_VALIDOS.has(status)) return res.status(400).json({ ok: false, erro: 'Status inválido.' });

    const projeto = estado.projetos.find((p) => String(p.id) === String(id));
    if (!projeto) return res.status(404).json({ ok: false, erro: 'Projeto não encontrado.' });

    projeto.status = status;
    await salvarEstado();
    res.json({ ok: true, projeto });
});

app.delete('/api/projetos/:id', async (req, res) => {
    const { id } = req.params;
    estado.projetos = estado.projetos.filter((p) => String(p.id) !== String(id));
    await salvarEstado();
    res.json({ ok: true });
});

app.delete('/api/projetos', async (req, res) => {
    estado.projetos = [];
    await salvarEstado();
    res.json({ ok: true });
});

// Comunicados
app.get('/api/comunicados', (req, res) => {
    res.json(estado.comunicados);
});

app.post('/api/comunicados', async (req, res) => {
    const titulo = String((req.body && req.body.titulo) || '').trim();
    const texto = String((req.body && req.body.texto) || '').trim();
    if (!titulo || !texto) return res.status(400).json({ ok: false, erro: 'Preencha título e mensagem.' });

    const comunicado = {
        id: Date.now(),
        titulo,
        texto,
        data: new Date().toLocaleDateString('pt-BR')
    };
    estado.comunicados.push(comunicado);
    await salvarEstado();
    res.status(201).json({ ok: true, comunicado });
});

app.delete('/api/comunicados/:id', async (req, res) => {
    const { id } = req.params;
    estado.comunicados = estado.comunicados.filter((c) => String(c.id) !== String(id));
    await salvarEstado();
    res.json({ ok: true });
});

// ---------- Inicialização ----------
inicializarBanco()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`A Tribuna do SENAI rodando em http://localhost:${PORT}`);
        });
    })
    .catch((err) => {
        console.error('Falha ao iniciar servidor:', err);
        process.exit(1);
    });
