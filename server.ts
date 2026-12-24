import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { handleAdApiRequest } from './server/adRewardHandler';
import { applyNitroApiCors } from './server/firestoreRestCore';
import { handleFootballApiRequest } from './server/footballHandler';
import {
  handleNitroCardsApiRequest,
  warnIfMissingPersistentSigningSecret,
} from './server/nitroCardsHandler';

const app = express();
app.disable('x-powered-by');
const port = Number(process.env.PORT) || 3000;
const distDir = resolve(process.cwd(), 'dist');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(async (req, res, next) => {
  try {
    if (applyNitroApiCors(req, res)) return;
    if (await handleAdApiRequest(req, res)) return;
    if (await handleNitroCardsApiRequest(req, res)) return;
    if (await handleFootballApiRequest(req, res)) return;
    next();
  } catch (err) {
    next(err);
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({
    ok: false,
    errorCode: 'API_NOT_FOUND',
    error: 'المسار المطلوب في واجهة البرمجة غير موجود.',
  });
});

if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(resolve(distDir, 'index.html'));
  });
}

app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[NITRO server error]', err);
  if (res.headersSent) return;
  if (req.path.startsWith('/api/')) {
    res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقاً.' });
    return;
  }
  res.status(500).send('Internal Server Error');
});

app.listen(port, '0.0.0.0', () => {
  warnIfMissingPersistentSigningSecret();
  console.log(`NITRO server listening on port ${port}`);
});
