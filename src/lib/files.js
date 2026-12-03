export const uid = () =>
  globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const AUDIO_RE = /\.(mp3|m4a|mp4|aac|wav|ogg|oga|flac|opus|weba|webm)$/i;
const IMAGE_RE = /\.(jpe?g|png|webp|gif|avif)$/i;

export const isAudioFile = (file) =>
  Boolean(file?.type?.startsWith('audio/') || AUDIO_RE.test(file?.name || ''));

export const isImageFile = (file) =>
  Boolean(file?.type?.startsWith('image/') || IMAGE_RE.test(file?.name || ''));

export function cleanBase(name = '') {
  let base = String(name).replace(/^SpotiDownloader\.com\s*[-–]\s*/i, '');
  while (AUDIO_RE.test(base)) base = base.replace(AUDIO_RE, '');
  return base.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseName(name = '') {
  const base = cleanBase(name);
  const match = base.match(/^(.*?)\s+[–—-]\s+(.+)$/);
  if (match) {
    return { artist: match[1].trim(), title: match[2].trim() || base };
  }
  return { artist: '', title: base };
}

export function normalizeText(str = '') {
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function cleanAlbumName(raw = '') {
  const name = String(raw)
    .replace(/^SpotiDownloader\.com\s*[-–]\s*/i, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return 'Sencillos';
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function hueOf(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) % 360;
  return h;
}

export function initialsOf(str = '') {
  const parts = str.split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((w) => w[0]).join('').toUpperCase() || '♪';
}

export function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const dirsOf = (relPath = '') =>
  String(relPath).replace(/\\/g, '/').split('/').filter(Boolean).slice(0, -1);

/**
 * Convierte los archivos elegidos en un plan de álbumes:
 * - cada carpeta de origen se vuelve un álbum (nombre limpio)
 * - si hay una imagen en la carpeta, se usa como portada
 * - las canciones que ya existen (mismo título/artista) se omiten
 */
export function buildPlan(entries, existingTracks = [], skipDuplicates = true) {
  const list = (entries || []).map((e) => ({
    file: e.file,
    relPath: String(e.relPath || '').replace(/\\/g, '/'),
  }));

  const covers = new Map();
  let ignored = 0;
  for (const entry of list) {
    if (isImageFile(entry.file)) {
      const key = dirsOf(entry.relPath).join('/');
      if (!covers.has(key)) covers.set(key, entry.file);
    } else if (!isAudioFile(entry.file)) {
      ignored += 1;
    }
  }

  const audios = list
    .filter((e) => isAudioFile(e.file))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  // Se agrupa antes de interpretar los nombres porque el formato depende de la
  // carpeta: "Anuel AA - Bichote" es artista-título, pero en una playlist
  // "De Lejitos - Remix" es título-versión.
  const folders = new Map();
  for (const entry of audios) {
    const dirs = dirsOf(entry.relPath);
    const key = dirs.join('/');
    const base = cleanBase(entry.file.name);
    const match = base.match(/^(.*?)\s+[–—-]\s+(.+)$/);
    if (!folders.has(key)) folders.set(key, { dirs, items: [] });
    folders.get(key).items.push({
      file: entry.file,
      base,
      artistPart: match ? match[1].trim() : '',
      titlePart: match ? match[2].trim() || base : '',
    });
  }

  const known = existingTracks
    .map((t) => ({
      title: normalizeText(t.title || ''),
      artist: normalizeText(t.artist || ''),
    }))
    .filter((t) => t.title);

  const seen = [...known];
  const groups = [];
  let duplicates = 0;

  for (const [groupKey, folder] of folders) {
    const partCounts = new Map();
    for (const item of folder.items) {
      if (!item.artistPart) continue;
      const key = normalizeText(item.artistPart);
      partCounts.set(key, (partCounts.get(key) || 0) + 1);
    }
    const splitNames = [...partCounts.values()].some((count) => count >= 2);

    const dirs = folder.dirs;
    const label = dirs.length ? dirs[dirs.length - 1] : 'Sencillos';
    const group = {
      key: groupKey,
      name: cleanAlbumName(label),
      artist: '',
      cover: covers.get(groupKey) || null,
      items: [],
    };
    const artistCounts = new Map();

    for (const entry of folder.items) {
      const artist = splitNames && entry.artistPart ? entry.artistPart : '';
      const title = splitNames ? entry.titlePart || entry.base : entry.base;
      const titleKey = normalizeText(title);
      if (!titleKey) {
        ignored += 1;
        continue;
      }
      const artistKey = normalizeText(artist);
      if (skipDuplicates) {
        const repeated = seen.some(
          (item) =>
            item.title === titleKey &&
            (item.artist === artistKey || !item.artist || !artistKey)
        );
        if (repeated) {
          duplicates += 1;
          continue;
        }
      }
      seen.push({ title: titleKey, artist: artistKey });
      if (artist) artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
      group.items.push({
        id: uid(),
        file: entry.file,
        title,
        artist,
        duration: 0,
        status: 'queued',
        error: '',
      });
    }

    if (!group.items.length) continue;
    let best = '';
    let bestCount = 0;
    for (const [name, count] of artistCounts) {
      if (count > bestCount) {
        best = name;
        bestCount = count;
      }
    }
    group.artist = splitNames ? best : '';
    groups.push(group);
  }

  return {
    groups,
    duplicates,
    ignored,
    total: groups.reduce((sum, group) => sum + group.items.length, 0),
  };
}

export function readDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (duration) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      audio.removeAttribute('src');
      resolve(duration);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => finish(0);
    setTimeout(() => finish(0), 8000);
    audio.src = url;
  });
}

export async function pool(tasks, limit, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const index = next;
      next += 1;
      await worker(tasks[index]);
    }
  });
  await Promise.all(runners);
}
