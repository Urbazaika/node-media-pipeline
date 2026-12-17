const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { detectImageFormat } = require('./utils/magicBytes');
const { processImage, UPLOADS_DIR } = require('./services/mediaService');

const app = express();
const PORT = 3000;

const MANIFEST_PATH = path.join(UPLOADS_DIR, 'manifest.json');

async function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(MANIFEST_PATH)) {
    await fs.promises.writeFile(MANIFEST_PATH, JSON.stringify([]));
  }
}

async function readManifest() {
  const data = await fs.promises.readFile(MANIFEST_PATH, 'utf-8');
  return JSON.parse(data);
}

async function writeManifest(list) {
  await fs.promises.writeFile(MANIFEST_PATH, JSON.stringify(list, null, 2));
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  }
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));

app.post('/api/images', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }

    const format = detectImageFormat(req.file.buffer);
    if (!format) {
      return res.status(400).json({ error: 'Файл не является допустимым изображением (JPEG, PNG или WebP)' });
    }

    const watermarkText = req.body.watermark || '';
    const quality = parseInt(req.body.quality) || 80;

    const result = await processImage(req.file.buffer, {
      originalFormat: format,
      watermarkText,
      quality
    });

    const manifest = await readManifest();
    manifest.unshift(result);
    await writeManifest(manifest);

    res.status(201).json(result);
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/images', async (req, res) => {
  try {
    const manifest = await readManifest();
    res.json(manifest);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка чтения реестра' });
  }
});

app.delete('/api/images/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const manifest = await readManifest();
    const index = manifest.findIndex((item) => item.id === id);

    if (index === -1) {
      return res.status(404).json({ error: 'Изображение не найдено' });
    }

    const item = manifest[index];
    const thumbPath = path.join(UPLOADS_DIR, path.basename(item.thumbUrl));
    const fullPath = path.join(UPLOADS_DIR, path.basename(item.fullUrl));

    await Promise.all([
      fs.promises.unlink(thumbPath).catch(() => {}),
      fs.promises.unlink(fullPath).catch(() => {})
    ]);

    manifest.splice(index, 1);
    await writeManifest(manifest);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка удаления' });
  }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Файл превышает лимит 5 МБ' });
    }
    return res.status(400).json({ error: 'Ошибка загрузки: ' + err.code });
  }
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

ensureUploadsDir().then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Сервер запущен: http://localhost:${PORT}`);
  });
});