const { spawn } = require('child_process');
const path = require('path');

// Determine Electron path
let electronPath;
try {
  electronPath = require('electron');
} catch (e) {
  console.error("Electron not installed or could not be required. Please make sure npm install finishes.");
  process.exit(1);
}

console.log("Starting Vite development server...");

// Spawn Vite
const viteProcess = spawn('npx', ['vite'], {
  shell: true,
  env: { ...process.env, FORCE_COLOR: 'true' }
});

let electronStarted = false;

viteProcess.stdout.on('data', (data) => {
  const output = data.toString();
  console.log(`[Vite] ${output.trim()}`);

  // Check if Vite is ready and Electron hasn't started yet
  if (!electronStarted && (output.includes('Local:') || output.includes('http://localhost:'))) {
    electronStarted = true;
    console.log("Vite server is ready! Spawning Electron window...");

    // Spawn Electron
    const electronProcess = spawn(electronPath, ['electron.cjs'], {
      shell: true,
      env: { ...process.env, NODE_ENV: 'development' },
      stdio: 'inherit'
    });

    electronProcess.on('close', (code) => {
      console.log(`Electron process exited with code ${code}. Stopping Vite...`);
      viteProcess.kill();
      process.exit(code);
    });
  }
});

viteProcess.stderr.on('data', (data) => {
  console.error(`[Vite Error] ${data.toString().trim()}`);
});

viteProcess.on('close', (code) => {
  console.log(`Vite process exited with code ${code}`);
  process.exit(code);
});

// Clean up child processes on main process exit
process.on('SIGINT', () => {
  viteProcess.kill();
  process.exit(0);
});

process.on('SIGTERM', () => {
  viteProcess.kill();
  process.exit(0);
});
