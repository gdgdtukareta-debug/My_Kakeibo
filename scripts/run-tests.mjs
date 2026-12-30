import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const testFiles = fs
    .readdirSync(path.join(process.cwd(), 'lib'))
    .filter((name) => name.endsWith('.test.ts'))
    .map((name) => path.join('lib', name));

if (testFiles.length === 0) {
    console.log('No test files found.');
    process.exit(0);
}

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kakeibo-tests-'));
const tscBin = path.join(
    process.cwd(),
    'node_modules',
    'typescript',
    'bin',
    'tsc'
);

try {
    const compile = spawnSync(
        process.execPath,
        [
            tscBin,
            '--module',
            'commonjs',
            '--moduleResolution',
            'node',
            '--target',
            'es2022',
            '--esModuleInterop',
            '--skipLibCheck',
            '--outDir',
            outDir,
            ...testFiles,
        ],
        { stdio: 'inherit' }
    );
    if (compile.status !== 0) {
        process.exit(compile.status ?? 1);
    }

    const compiledTests = testFiles.map((f) =>
        path.join(outDir, f.replace(/\.ts$/, '.js'))
    );
    const run = spawnSync(process.execPath, ['--test', ...compiledTests], {
        stdio: 'inherit',
    });
    process.exit(run.status ?? 1);
} finally {
    fs.rmSync(outDir, { recursive: true, force: true });
}
