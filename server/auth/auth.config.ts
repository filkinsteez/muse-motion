import path from 'node:path';
import dotenv from 'dotenv';
import { getBetterAuth } from './betterAuth';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

export const auth = getBetterAuth()!;
