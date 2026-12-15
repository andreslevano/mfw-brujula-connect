import { listen, loadRuntime } from '@brujula/shared';
import { compose } from './compose.js';

await listen(await compose(), Number(process.env.PORT ?? 8080), loadRuntime().isLocal);
