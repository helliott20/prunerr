import { Router } from 'express';
import { fetchMediaImage } from '../services/mediaImages';

const router = Router();

// GET /api/images/<path on the media server> - A poster, without giving the browser the server's token
router.get('/*path', async (req, res) => {
  const { tag } = req.query;
  const image = await fetchMediaImage(req.path, typeof tag === 'string' ? tag : undefined);
  if (!image) {
    res.status(404).json({ success: false, error: 'Image not found' });
    return;
  }
  res.setHeader('Content-Type', image.type);
  // The path changes with the picture, so the browser can keep it.
  res.setHeader('Cache-Control', 'private, max-age=604800');
  res.send(image.body);
});

export default router;
