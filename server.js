const express = require('express');
const path = require('path');
const noblox = require('noblox.js');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(__dirname));

// Variáveis de ambiente (configure no CMD antes de rodar)
const ROBLOX_COOKIE = process.env.ROBLOX_COOKIE || '';
const DEFAULT_GROUP_ID = Number(process.env.GROUP_ID || 33445566);

let botLogado = false;

async function iniciarBotRoblox() {
  if (!ROBLOX_COOKIE) {
    console.warn('[BOT] ROBLOX_COOKIE não definido. Promoções ficarão apenas no site.');
    return;
  }
  try {
    await noblox.setCookie(ROBLOX_COOKIE);
    const currentUser = await noblox.getCurrentUser();
    botLogado = true;
    console.log(`[BOT] Conectado no Roblox como: ${currentUser.UserName} (${currentUser.UserID})`);
  } catch (err) {
    botLogado = false;
    console.error('[BOT] Falha ao autenticar cookie:', err.message);
  }
}

// Rota para verificar a bio publica do Roblox sem bloqueio CORS no navegador
app.post('/verificar-bio', async (req, res) => {
  try {
    const rawNick = (req.body && (req.body.nick || req.body.username)) || '';
    const cleanNick = String(rawNick).replace(/^@/, '').trim();
    const codigo = String((req.body && req.body.codigo) || '').trim();

    if (!cleanNick) {
      return res.status(400).json({ ok: false, erro: 'Informe um Nickname valido do Roblox.' });
    }

    const userResp = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [cleanNick], excludeBannedUsers: false })
    });

    if (!userResp.ok) {
      return res.status(502).json({ ok: false, erro: 'Falha ao consultar a API de usuarios do Roblox.' });
    }

    const userData = await userResp.json();
    if (!userData || !Array.isArray(userData.data) || userData.data.length === 0) {
      return res.status(404).json({ ok: false, erro: `O usuario "${cleanNick}" nao existe no Roblox.` });
    }

    const userId = userData.data[0].id;
    const resolvedName = userData.data[0].name || cleanNick;

    const detailResp = await fetch(`https://users.roblox.com/v1/users/${userId}`);
    let bioAtual = '';
    if (detailResp.ok) {
      const detailJson = await detailResp.json();
      bioAtual = String(detailJson.description || '');
    }

    const bioOk = codigo ? bioAtual.toLowerCase().includes(codigo.toLowerCase()) : false;

    return res.json({
      ok: true,
      userId,
      username: resolvedName,
      bioAtual,
      bioEncontrada: bioAtual,
      bioOk,
      verificado: bioOk,
      avatarUrl: `/avatar/${userId}`
    });
  } catch (err) {
    console.error('Erro em /verificar-bio:', err);
    return res.status(500).json({ ok: false, erro: err.message || 'Erro interno ao verificar bio.' });
  }
});

// Rota proxy para carregar o avatar do Roblox sem bloqueio CORS
app.get('/avatar/:userId', async (req, res) => {
  try {
    const userId = String(req.params.userId || '').replace(/[^0-9]/g, '');
    if (!userId) {
      return res.status(400).send('userId invalido');
    }

    const thumbResp = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`
    );
    if (!thumbResp.ok) {
      return res.status(502).send('Erro ao buscar thumbnail no Roblox');
    }

    const thumbJson = await thumbResp.json();
    const imageUrl =
      thumbJson &&
      Array.isArray(thumbJson.data) &&
      thumbJson.data[0] &&
      thumbJson.data[0].imageUrl;

    if (!imageUrl) {
      return res.status(404).send('Avatar nao encontrado');
    }

    return res.redirect(imageUrl);
  } catch (err) {
    console.error('Erro em /avatar/:userId:', err);
    return res.status(500).send('Erro ao carregar avatar');
  }
});

// Rota que promove o jogador no grupo real do Roblox
app.post('/api/promote', async (req, res) => {
  try {
    const { targetNick, rankCode, rankName, groupId } = req.body || {};
    const targetGroup = Number(groupId) || DEFAULT_GROUP_ID;

    if (!targetNick) {
      return res.status(400).json({ ok: false, erro: 'Nick do alvo não informado.' });
    }

    if (!botLogado) {
      return res.status(503).json({ ok: false, erro: 'Bot não está logado no Roblox (verifique ROBLOX_COOKIE).' });
    }

    const userId = await noblox.getIdFromUsername(String(targetNick).trim());
    if (!userId) {
      return res.status(404).json({ ok: false, erro: `Jogador ${targetNick} não encontrado no Roblox.` });
    }

    // Busca todos os cargos do grupo para encontrar o cargo correspondente ao rankCode ou rankName
    const roles = await noblox.getRoles(targetGroup);
    const codeClean = String(rankCode || '').toLowerCase().trim();
    const nameClean = String(rankName || '').toLowerCase().trim();

    const matchedRole = roles.find(r => {
      const rName = r.name.toLowerCase();
      return (codeClean && rName.includes(codeClean)) || (nameClean && rName.includes(nameClean));
    });

    if (!matchedRole) {
      return res.status(400).json({
        ok: false,
        erro: `Cargo "${rankCode} ${rankName}" não encontrado no grupo ${targetGroup}. Cargos existentes: ${roles.map(r => r.name).join(', ')}`
      });
    }

    await noblox.setRank(targetGroup, Number(userId), matchedRole.id);
    console.log(`[BOT PROMOVEU] ${targetNick} -> ${matchedRole.name} (Grupo ${targetGroup})`);

    return res.json({
      ok: true,
      mensagem: `${targetNick} promovido para ${matchedRole.name} no grupo do Roblox!`
    });
  } catch (err) {
    console.error('[ERRO PROMOVER ROBLOX]', err);
    return res.status(500).json({ ok: false, erro: err.message || 'Erro ao promover no Roblox.' });
  }
});

app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

iniciarBotRoblox().then(() => {
  app.listen(PORT, () => {
    console.log(`Portal EB DO DRAXX rodando em http://localhost:${PORT}`);
  });
});