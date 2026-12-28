import { call } from './api.js';
import { byId } from './dom.js';

byId('address').textContent = `${location.host}/article`;
byId('print').addEventListener('click', () => window.print());

const { settings } = await call('GET', '/api/mine').catch(() => ({ settings: {} }));
byId('deadline').textContent = settings.deadline || '';
