// Entrada e saída do sistema. O acesso é só pela conta Google (OAuth).
const crypto = require('crypto');
const usuarios = require('../../models/usuarios');
const alunos = require('../../models/alunos');
const professores = require('../../models/professores');
const { setFlash, iniciarSessao, iniciarCadastro } = require('../../middleware/auth');
const { DOMINIO_PROFESSOR, ADMIN_PRINCIPAL_EMAIL } = require('../../config/constants');

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;

const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;

const GOOGLE_CALLBACK_URL = process.env.GOOGLE_CALLBACK_URL;

function tipoPorEmail(email) {
    const lower = (email || '').toLowerCase();
    return lower.endsWith(DOMINIO_PROFESSOR) ? 'professor' : 'aluno';
}

function login(req, res) {
    if (req.session.user) {
        if (req.session.user.cargo === 'supervisor' && !req.session.user.supervisorAprovado) {
            return res.redirect('/supervisor/pendente');
        }
        return res.redirect(req.session.user.tipo === 'professor' ? '/professor/inicio' : '/aluno/dashboard');
    }
    res.redirect(req.session.novoEstudante ? '/cadastro' : '/');
}

// "Iniciar meu estágio", na tela inicial: o estudante entra com o Google e vai
// direto para o cadastro do estágio. O e-mail fica confirmado pelo Google.
const DESTINO_ESTAGIO = '/aluno/estagio';

function iniciarEstagio(req, res) {
    const usuario = req.session.user;
    if (usuario) return res.redirect(usuario.tipo === 'aluno' ? DESTINO_ESTAGIO : '/login');
    if (req.session.novoEstudante) return res.redirect('/cadastro');
    req.session.depoisDoLogin = DESTINO_ESTAGIO;
    req.session.save(() => res.redirect('/auth/google'));
}

function entrar(req, res) {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_CALLBACK_URL) {
        setFlash(req, 'error', 'Login com Google ainda não foi configurado.');
        return res.redirect('/login');
    }

    const state = crypto.randomBytes(16).toString('hex');
    req.session.googleOauthState = state;

    const params = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: GOOGLE_CALLBACK_URL,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        access_type: 'online',
    });
    // "Entre com outra conta": o Google mostra a lista de contas em vez de repetir a última
    if (req.query.trocar) params.set('prompt', 'select_account');

    req.session.save((err) => {
        if (err) {
            console.error('[auth/google] erro ao salvar sessão:', err.message);
            setFlash(req, 'error', 'Não foi possível iniciar o login com o Google. Tente novamente.');
            return res.redirect('/login');
        }
        res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
    });
}

async function retorno(req, res) {
    const { code, state } = req.query;

    if (!code || !state || state !== req.session.googleOauthState) {
        delete req.session.googleOauthState;
        setFlash(req, 'error', 'Falha na autenticação com o Google. Tente novamente.');
        return res.redirect('/login');
    }
    delete req.session.googleOauthState;

    try {
        const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: GOOGLE_CLIENT_ID,
                client_secret: GOOGLE_CLIENT_SECRET,
                code,
                grant_type: 'authorization_code',
                redirect_uri: GOOGLE_CALLBACK_URL,
            }),
        });
        const tokenData = await tokenResp.json();

        if (!tokenResp.ok || !tokenData.access_token) {
            console.error('[auth/google/callback] sem access_token:', tokenData);
            setFlash(req, 'error', 'Não foi possível concluir o login com o Google.');
            return res.redirect('/login');
        }

        const perfilResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
            headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        const perfil = await perfilResp.json();

        if (!perfilResp.ok || !perfil.sub || !perfil.email || !perfil.email_verified) {
            setFlash(req, 'error', 'Sua conta do Google precisa ter um e-mail verificado e acessível.');
            return res.redirect('/login');
        }

        const email = perfil.email.toLowerCase();
        const googleId = perfil.sub;
        const nome = perfil.name || email.split('@')[0];
        const avatarUrl = perfil.picture || null;

        let usuario = await usuarios.buscarPorGoogleId(googleId);
        if (!usuario) {
            const porEmail = await usuarios.buscarPorEmail(email);
            if (porEmail) {
                if (!porEmail.ativo) {
                    setFlash(req, 'error', 'Esta conta foi desativada. Entre em contato com a instituição.');
                    return res.redirect('/login');
                }
                // só vincula conta que ainda não tem Google: um e-mail igual não
                // basta para assumir uma conta já ligada a outra pessoa
                usuario = await usuarios.vincularGoogleId(porEmail.id, googleId, avatarUrl);
                if (!usuario) {
                    console.warn('[auth/google/callback] e-mail já vinculado a outra conta Google: usuário', porEmail.id);
                    setFlash(req, 'error', 'Este e-mail já está vinculado a outra conta Google. Procure o setor de estágios para atualizar o cadastro.');
                    return res.redirect('/login');
                }
            }
        }

        if (!usuario) {
            // fora do campus, entrar não cria conta: primeiro vem o cadastro do estágio.
            // Supervisor externo só é cadastrado pelo setor, e aí já entra como supervisor
            if (tipoPorEmail(email) === 'aluno') {
                await iniciarCadastro(req, { nome, email, google_id: googleId, avatar_url: avatarUrl });
                return res.redirect('/cadastro');
            }
            usuario = await usuarios.criar({ nome, email, tipo: 'professor', googleId, avatarUrl });
            const ehAdminPrincipal = email === ADMIN_PRINCIPAL_EMAIL.toLowerCase();
            await professores.criar({ usuarioId: usuario.id, cargo: ehAdminPrincipal ? 'admin' : 'comum' });
        }

        if (!usuario.ativo) {
            setFlash(req, 'error', 'Esta conta foi desativada. Entre em contato com a instituição.');
            return res.redirect('/login');
        }
        // conta antiga que nunca concluiu o cadastro: mesmo caminho do primeiro acesso
        if (usuario.tipo === 'aluno' && !await alunos.buscarPorUsuarioId(usuario.id)) {
            await iniciarCadastro(req, usuario);
            return res.redirect('/cadastro');
        }

        let cargo = null;
        let supervisorAprovado = true;
        if (usuario.tipo === 'professor') {
            const professor = await professores.buscarPorUsuarioId(usuario.id);
            cargo = professor ? professor.cargo : 'comum';
            supervisorAprovado = professor ? professor.aprovado : true;
        }

        // a sessão é trocada no login: guarda antes para onde o estudante queria ir
        const depoisDoLogin = req.session.depoisDoLogin === DESTINO_ESTAGIO ? DESTINO_ESTAGIO : null;
        await iniciarSessao(req, {
            id: usuario.id,
            nome: usuario.nome,
            email: usuario.email,
            tipo: usuario.tipo,
            cargo,
            supervisorAprovado,
            avatarEmoji: usuario.avatar_emoji || null,
        });

        if (usuario.tipo === 'professor') {
            if (cargo === 'supervisor' && !supervisorAprovado) {
                return res.redirect('/supervisor/pendente');
            }
            return res.redirect('/professor/inicio');
        }
        // sem estágio aprovado, /aluno/dashboard leva ao cadastro em análise
        res.redirect(depoisDoLogin || '/aluno/dashboard');
    } catch (err) {
        console.error('[auth/google/callback] erro:', err.message);
        setFlash(req, 'error', 'Erro ao autenticar com o Google. Tente novamente.');
        res.redirect('/login');
    }
}

function sair(req, res) {
    req.session.destroy(() => res.redirect('/login'));
}

module.exports = { login, iniciarEstagio, entrar, retorno, sair };
