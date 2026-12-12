// Lance l'agent Onda sans interface (tests et dépannage) : npm run agent
'use strict';
const path = require('path');
const { Agent } = require('./agent');

const root = path.join(__dirname, '..');
const agent = new Agent({
  appDir: path.join(root, 'app'),
  dataDir: process.env.ONDA_DATA || path.join(root, '.agent-data'),
  enginePath: process.env.ONDA_ENGINE || path.join(root, 'engine', 'bin', 'Release', 'net48', 'OndaEngine.exe'),
  port: process.env.ONDA_PORT,
  version: require('../package.json').version,
});
agent.on('log', m => console.log('[log]', m));
agent.on('paired', d => console.log('[appairé]', d.name));
agent.on('clients', n => console.log('[télécommandes]', n));
agent.start().then(async port => {
  const info = await agent.pairInfo();
  console.log(`Onda écoute sur le port ${port}`);
  console.log(`Code d'appairage : ${info.code}  —  ${info.url}`);
  console.log(`Jeton local : ${agent.localToken}`);
}).catch(e => { console.error('Démarrage impossible :', e.message); process.exit(1); });
process.on('SIGINT', () => { agent.stop(); setTimeout(() => process.exit(0), 500); });
