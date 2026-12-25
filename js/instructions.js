import { call } from './api.js';
import { byId, show } from './dom.js';

byId('address').textContent = `${location.host}/article`;
byId('print').addEventListener('click', () => window.print());

const { settings } = await call('GET', '/api/mine').catch(() => ({ settings: {} }));
const { helpName, helpPhone, helpEmail, deadline } = settings;
const ways = [helpPhone && `call ${helpPhone}`, helpEmail && `write to ${helpEmail}`].filter(Boolean).join(' or ');

show(byId('help-heading'), Boolean(ways));
byId('help').textContent = ways && `Ask ${helpName || 'the editor'}: ${ways}.`;
byId('deadline').textContent = deadline || '';
