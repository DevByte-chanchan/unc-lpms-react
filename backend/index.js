import './config/env.js';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { sequelize } from './models/index.js';
import coursesRouter from './routes/courses.js';
import outcomesRouter from './routes/outcomes.js';
import itemsRouter from './routes/items.js';
import attachmentsRouter from './routes/attachments.js';
import statusRouter from './routes/status.js';
import commentsRouter from './routes/comments.js';
import aiRouter from './routes/ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(cors());
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

app.use('/api/courses', coursesRouter);
app.use('/api/courses', outcomesRouter);
app.use('/api/courses', itemsRouter);
app.use('/api/courses', attachmentsRouter);
app.use('/api/attachments', attachmentsRouter);
app.use('/api/courses', statusRouter);
app.use('/api/courses', commentsRouter);
app.use('/api/ai', aiRouter);

const distPath = path.resolve(__dirname, '..', 'dist');
const indexHtml = path.join(distPath, 'index.html');

if (fs.existsSync(indexHtml)) {
    const content = fs.readFileSync(indexHtml, 'utf-8');

    app.use(express.static(distPath));

    app.use((req, res, next) => {
        if (req.method === 'GET' && !req.path.startsWith('/api')) {
            res.status(200).send(content);
            return;
        }
        next();
    });
} else {
    console.log('Build not found — run "npm run build" in the project root first');
}

const PORT = process.env.PORT || 3000;

sequelize.sync({ alter: true }).then(() => {
    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
});
