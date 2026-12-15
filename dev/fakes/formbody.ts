import type { FastifyInstance } from 'fastify';

/** Lee `application/x-www-form-urlencoded` para `/oauth/token`. Envuelto para que valga en toda la app. */
async function formbody(app: FastifyInstance): Promise<void> {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
    done(null, Object.fromEntries(new URLSearchParams(String(body)))),
  );
}
export default Object.assign(formbody, { [Symbol.for('skip-override')]: true });
