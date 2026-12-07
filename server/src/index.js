import { testConnection } from './db.js';
import { createApp } from './create-app.js';
import { runDocumentReminders } from './services/document-notifications.js';
import { publishDueAnnouncements } from './services/announcements.js';
import { finalizeDueResignations } from './services/offboarding.js';
import pool from './db.js';
const PORT = Number(process.env.PORT) || 4001;
const app = createApp();

function scheduleJob(name, job, initialDelay, interval) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await job();
    } catch (err) {
      console.error(`${name} job failed:`, err.message);
    } finally {
      running = false;
    }
  };
  setTimeout(run, initialDelay).unref?.();
  setInterval(run, interval).unref?.();
}

function scheduleOffboardingFinalizer() {
  scheduleJob('Offboarding finalization', finalizeDueResignations, 0, 60 * 60 * 1000);
}

const server = app.listen(PORT, () => {
  console.log(`✓ Aurora HR API running at http://localhost:${PORT}`);
  scheduleJob('Document reminder', runDocumentReminders, 30_000, 12 * 60 * 60 * 1000);
  scheduleJob('Announcement publish', publishDueAnnouncements, 15_000, 60_000);
  scheduleOffboardingFinalizer();
  testConnection()
    .then((info) => console.log(`✓ Database connected — TiDB ${info.version}`))
    .catch((err) => console.error(`Database startup probe failed; API remains available: ${err.message}`));
});

async function gracefulShutdown(signal) {
  console.log(`${signal} received — shutting down gracefully.`);
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
  process.exit(0);
}

process.once('SIGTERM', () => gracefulShutdown('SIGTERM').catch(() => process.exit(1)));
process.once('SIGINT', () => gracefulShutdown('SIGINT').catch(() => process.exit(1)));
