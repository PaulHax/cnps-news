import { getDeployStore, getStore } from '@netlify/blobs';
import { createApi } from './api.js';

const SETTINGS = { name: 'newsletter', consistency: 'strong' };

// Every deploy shares the site's store, so previews of unfinished changes get one of their own instead.
const openStore = ({ deploy }) => (deploy.context === 'production' ? getStore(SETTINGS) : getDeployStore(SETTINGS));

export const handle = (request, context) =>
  createApi({ store: openStore(context), editorPassword: process.env.EDITOR_PASSWORD, address: context.ip })(request);
