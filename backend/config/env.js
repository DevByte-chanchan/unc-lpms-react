import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPaths = [
    path.resolve(__dirname, '..', '.env'),
    path.resolve(__dirname, '..', '..', '.env')
];

/**
 * Zero-dependency .env loader checking backend/.env first, then project-root .env.
 * Never overwrites environment variables already set in the shell.
 */
export function loadEnv() {
    for (const envPath of envPaths) {
        if (!fs.existsSync(envPath)) continue;
        try {
            const raw = fs.readFileSync(envPath, 'utf-8');
            for (const line of raw.split(/\r?\n/)) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;
                const eqIdx = trimmed.indexOf('=');
                if (eqIdx === -1) continue;
                const key = trimmed.slice(0, eqIdx).trim();
                let val = trimmed.slice(eqIdx + 1).trim();
                if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                    val = val.slice(1, -1);
                }
                if (key && process.env[key] === undefined) {
                    process.env[key] = val;
                }
            }
        } catch (err) {
            console.warn(`[env] Failed to parse ${envPath}:`, err.message);
        }
    }
}

loadEnv();
