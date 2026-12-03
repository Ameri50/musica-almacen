import { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchLibrary,
  isFatalStorageError,
  saveAlbumCloud,
  saveTrackCloud,
  storageErrorMessage,
  uploadAlbumCover,
  uploadTrackAudio,
} from '../lib/cloud.js';
import {
  buildPlan,
  fmtSize,
  fmtTime,
  hueOf,
  initialsOf,
  normalizeText,
  pool,
  readDuration,
  uid,
} from '../lib/files.js';

const ONDA_URL = 'https://ameri50.github.io/music/';
const NEW_ALBUM = '__new';

async function walkEntry(entry, out, base = '') {
  if (!entry) return;
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    out.push({ file, relPath: `${base}${entry.name}` });
    return;
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const children = await new Promise((resolve, reject) => {
      const all = [];
      const read = () => {
        reader.readEntries((batch) => {
          if (!batch.length) {
            resolve(all);
            return;
          }
          all.push(...batch);
          read();
        }, reject);
      };
      read();
    });
    for (const child of children) {
      await walkEntry(child, out, `${base}${entry.name}/`);
    }
  }
}

export default function Warehouse({ user, onSignOut }) {
  const [library, setLibrary] = useState({ albums: [], tracks: [] });
  const [entries, setEntries] = useState([]);
  const [plan, setPlan] = useState(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [mode, setMode] = useState('folders');
  const [singleAlbumId, setSingleAlbumId] = useState(NEW_ALBUM);
  const [singleName, setSingleName] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [banner, setBanner] = useState('');
  const [summary, setSummary] = useState(null);

  const folderInputRef = useRef(null);
  const filesInputRef = useRef(null);
  const stopRef = useRef(false);
  const albumIdsRef = useRef(new Map());
  const tracksRef = useRef([]);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    fetchLibrary()
      .then((next) => {
        if (!alive) return;
        tracksRef.current = next.tracks;
        setLibrary(next);
      })
      .catch((err) => {
        if (alive) {
          setBanner(`No se pudo leer la biblioteca compartida (${err?.code || err?.message || 'error'}).`);
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!entries.length) {
      setPlan(null);
      return;
    }
    setPlan(buildPlan(entries, tracksRef.current, skipDuplicates));
    albumIdsRef.current = new Map();
    setSummary(null);
  }, [entries, skipDuplicates]);

  useEffect(() => {
    albumIdsRef.current = new Map();
  }, [mode, singleAlbumId, singleName]);

  const addEntries = (list) => {
    if (!list.length) return;
    setBanner('');
    setSummary(null);
    setEntries((prev) => {
      const map = new Map(prev.map((e) => [`${e.relPath}|${e.file.size}`, e]));
      for (const item of list) {
        if (!item?.file) continue;
        map.set(`${item.relPath}|${item.file.size}`, item);
      }
      return [...map.values()];
    });
  };

  const onFolderPicked = (event) => {
    const picked = [...(event.target.files || [])].map((file) => ({
      file,
      relPath: file.webkitRelativePath || file.name,
    }));
    event.target.value = '';
    addEntries(picked);
  };

  const onFilesPicked = (event) => {
    const picked = [...(event.target.files || [])].map((file) => ({ file, relPath: file.name }));
    event.target.value = '';
    addEntries(picked);
  };

  const onDrop = async (event) => {
    event.preventDefault();
    setDragging(false);
    const transfer = event.dataTransfer;
    if (!transfer) return;
    const entriesList = [...(transfer.items || [])]
      .map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
      .filter(Boolean);
    if (entriesList.length) {
      const out = [];
      for (const entry of entriesList) await walkEntry(entry, out);
      addEntries(out);
      return;
    }
    if (transfer.files?.length) {
      addEntries([...transfer.files].map((file) => ({ file, relPath: file.name })));
    }
  };

  const groups = useMemo(() => {
    if (!plan) return [];
    if (mode !== 'one') return plan.groups;
    const items = plan.groups.flatMap((group) => group.items);
    if (!items.length) return [];
    const cover = plan.groups.find((group) => group.cover)?.cover || null;
    const fallback = plan.groups.length === 1 ? plan.groups[0].name : 'Mi música';
    return [
      {
        key: '__one',
        name: singleName.trim() || fallback,
        artist: '',
        cover,
        items,
      },
    ];
  }, [plan, mode, singleName]);

  const stats = useMemo(() => {
    const acc = { total: 0, done: 0, error: 0, uploading: 0, queued: 0, bytes: 0 };
    for (const group of groups) {
      for (const item of group.items) {
        acc.total += 1;
        acc.bytes += item.file.size;
        if (item.status === 'done') acc.done += 1;
        else if (item.status === 'error') acc.error += 1;
        else if (item.status === 'uploading') acc.uploading += 1;
        else acc.queued += 1;
      }
    }
    return acc;
  }, [groups]);

  const ownAlbums = useMemo(
    () => library.albums.filter((album) => (album.uid || album.ownerUid) === user.uid),
    [library, user.uid]
  );
  const albumsAlpha = useMemo(
    () => [...library.albums].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [library]
  );

  const patchItem = (id, patch) => {
    setPlan((current) =>
      current
        ? {
            ...current,
            groups: current.groups.map((group) => ({
              ...group,
              items: group.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
            })),
          }
        : current
    );
  };

  const renameGroup = (key, name) => {
    setPlan((current) =>
      current
        ? {
            ...current,
            groups: current.groups.map((group) => (group.key === key ? { ...group, name } : group)),
          }
        : current
    );
  };

  const ensureAlbum = async (name, artist, coverFile, key) => {
    const cached = albumIdsRef.current.get(key);
    if (cached) return cached;
    const existing = ownAlbums.find((album) => normalizeText(album.name) === normalizeText(name));
    if (existing) {
      albumIdsRef.current.set(key, existing.id);
      return existing.id;
    }
    const id = uid();
    let coverUrl = '';
    if (coverFile) {
      try {
        coverUrl = await uploadAlbumCover(user.uid, id, coverFile);
      } catch (err) {
        setBanner(storageErrorMessage(err));
      }
    }
    await saveAlbumCloud(user.uid, {
      id,
      name,
      artist: artist || '',
      coverUrl,
      createdAt: Date.now(),
    });
    albumIdsRef.current.set(key, id);
    return id;
  };

  const handleUpload = async () => {
    if (!groups.length || busy) return;
    setBusy(true);
    setSummary(null);
    setBanner('');
    stopRef.current = false;
    let albumErrors = 0;
    try {
      setPhase('Preparando álbumes…');
      for (const group of groups) {
        if (stopRef.current) break;
        try {
          if (mode === 'one' && singleAlbumId !== NEW_ALBUM) {
            albumIdsRef.current.set(group.key, singleAlbumId);
          } else {
            await ensureAlbum(group.name, group.artist, group.cover, group.key);
          }
        } catch (err) {
          albumErrors += 1;
          setBanner(storageErrorMessage(err));
          for (const item of group.items) {
            if (item.status !== 'done') {
              patchItem(item.id, { status: 'error', error: 'No se pudo crear el álbum' });
            }
          }
        }
      }

      const tasks = [];
      for (const group of groups) {
        const albumId = albumIdsRef.current.get(group.key);
        if (!albumId) continue;
        for (const item of group.items) {
          if (item.status !== 'done') tasks.push({ item, albumId });
        }
      }

      setPhase('Subiendo canciones…');
      let uploaded = 0;
      let failed = 0;
      await pool(tasks, 2, async ({ item, albumId }) => {
        if (stopRef.current) return;
        patchItem(item.id, { status: 'uploading', error: '' });
        try {
          const duration = item.duration || (await readDuration(item.file));
          await uploadTrackAudio(user.uid, item.id, item.file);
          await saveTrackCloud(user.uid, {
            id: item.id,
            albumId,
            title: item.title,
            artist: item.artist,
            duration,
            fileName: item.file.name,
            addedAt: Date.now(),
          });
          uploaded += 1;
          patchItem(item.id, { status: 'done', duration });
        } catch (err) {
          failed += 1;
          const fatal = isFatalStorageError(err);
          if (fatal) {
            stopRef.current = true;
            setBanner(storageErrorMessage(err));
          }
          patchItem(item.id, {
            status: 'error',
            error: fatal ? 'Cuota de Firebase llena' : storageErrorMessage(err),
          });
        }
      });

      setSummary({ uploaded, failed, stopped: stopRef.current, albumErrors });
      try {
        const next = await fetchLibrary();
        tracksRef.current = next.tracks;
        setLibrary(next);
      } catch {
        /* la próxima visita vuelve a leer la biblioteca */
      }
    } finally {
      setBusy(false);
      setPhase('');
    }
  };

  const handleStop = () => {
    stopRef.current = true;
    setPhase('Deteniendo…');
  };

  const clearSelection = () => {
    setEntries([]);
    setPlan(null);
    setSummary(null);
    albumIdsRef.current = new Map();
    setBanner('');
  };

  const shownName = singleName.trim() || (plan?.groups.length === 1 ? plan.groups[0].name : 'Mi música');
  const busyLabel = stats.uploading > 0 ? 'Subiendo' : 'Preparando';
  const progress = stats.total ? Math.round(((stats.done + stats.error) / stats.total) * 100) : 0;
  const uploadLabel = busy
    ? `${busyLabel} ${stats.done + stats.error}/${stats.total}`
    : stats.done && stats.done < stats.total
      ? `Reintentar fallidos (${stats.error})`
      : 'Subir a ONDA';

  return (
    <div className="warehouse">
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" aria-hidden="true" />
          ONDA <span className="brand-tag">almacén</span>
        </div>
        <div className="topbar-right">
          <span className="account-email" title={user.email || ''}>{user.email}</span>
          <a className="btn btn-ghost btn-sm" href={ONDA_URL}>Abrir ONDA</a>
          <button className="btn btn-ghost btn-sm" type="button" onClick={onSignOut}>Salir</button>
        </div>
      </header>

      <main className="warehouse-main">
        <section className="intro">
          <h1>Del disco duro a ONDA</h1>
          <p>
            Cada carpeta se vuelve un álbum y su imagen se usa como portada. Las canciones
            suben con la cuenta <strong>{user.email}</strong> y aparecen de inmediato en la
            biblioteca compartida: cualquier sesión de ONDA las ve, también las de Google.
          </p>
        </section>

        <section
          className={`dropzone${dragging ? ' is-dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={busy ? (event) => event.preventDefault() : onDrop}
        >
          <div className="dropzone-icon" aria-hidden="true">♪</div>
          <p className="dropzone-title">Arrastra aquí la carpeta de música</p>
          <p className="dropzone-sub">o elige los archivos a mano (MP3, M4A, WAV, FLAC, OGG)</p>
          <div className="dropzone-actions">
            <button
              className="btn"
              type="button"
              onClick={() => folderInputRef.current?.click()}
              disabled={busy}
            >
              Elegir carpeta
            </button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => filesInputRef.current?.click()}
              disabled={busy}
            >
              Elegir archivos
            </button>
          </div>
          <input
            ref={folderInputRef}
            className="visually-hidden"
            type="file"
            multiple
            onChange={onFolderPicked}
            disabled={busy}
          />
          <input
            ref={filesInputRef}
            className="visually-hidden"
            type="file"
            accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg,.aac,.opus,.mp4"
            multiple
            onChange={onFilesPicked}
            disabled={busy}
          />
        </section>

        {banner ? <p className="alert" role="alert">{banner}</p> : null}

        {plan ? (
          <section className="plan">
            <div className="plan-head">
              <div>
                <h2>
                  {stats.total} {stats.total === 1 ? 'canción' : 'canciones'} en {groups.length} álbum
                  {groups.length === 1 ? '' : 'es'}
                </h2>
                <p className="plan-sub">
                  {fmtSize(stats.bytes)}
                  {plan.duplicates ? ` · ${plan.duplicates} duplicada${plan.duplicates === 1 ? '' : 's'} omitida${plan.duplicates === 1 ? '' : 's'}` : ''}
                  {plan.ignored ? ` · ${plan.ignored} archivo${plan.ignored === 1 ? '' : 's'} no musical${plan.ignored === 1 ? '' : 'es'}` : ''}
                </p>
              </div>
              <div className="plan-head-actions">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    disabled={busy}
                    onChange={(event) => setSkipDuplicates(event.target.checked)}
                  />
                  Omitir canciones que ya están en ONDA
                </label>
                <button className="btn btn-ghost btn-sm" type="button" onClick={clearSelection} disabled={busy}>
                  Quitar selección
                </button>
              </div>
            </div>

            <div className="plan-controls">
              <div className="segmented" role="group" aria-label="Cómo agrupar los álbumes">
                <button
                  type="button"
                  className={mode === 'folders' ? 'is-active' : ''}
                  onClick={() => setMode('folders')}
                  disabled={busy}
                >
                  Un álbum por carpeta
                </button>
                <button
                  type="button"
                  className={mode === 'one' ? 'is-active' : ''}
                  onClick={() => setMode('one')}
                  disabled={busy}
                >
                  Todo en un álbum
                </button>
              </div>

              {mode === 'one' ? (
                <div className="one-picker">
                  <label>
                    <span>Álbum</span>
                    <select
                      value={singleAlbumId}
                      onChange={(event) => setSingleAlbumId(event.target.value)}
                      disabled={busy}
                    >
                      <option value={NEW_ALBUM}>Nuevo álbum…</option>
                      {albumsAlpha.map((album) => (
                        <option key={album.id} value={album.id}>
                          {album.name}
                          {album.artist ? ` · ${album.artist}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {singleAlbumId === NEW_ALBUM ? (
                    <label>
                      <span>Nombre del álbum</span>
                      <input
                        type="text"
                        value={singleName}
                        placeholder={shownName}
                        onChange={(event) => setSingleName(event.target.value)}
                        disabled={busy}
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
            </div>

            <ul className="groups">
              {groups.map((group) => (
                <li key={group.key} className="group">
                  <div className="group-head">
                    <CoverThumb file={group.cover} name={group.name} />
                    <div className="group-meta">
                      {mode === 'folders' ? (
                        <input
                          className="album-name"
                          type="text"
                          value={group.name}
                          onChange={(event) => renameGroup(group.key, event.target.value)}
                          disabled={busy}
                          aria-label="Nombre del álbum"
                        />
                      ) : (
                        <h3>{group.name}</h3>
                      )}
                      <p>{group.items.length} {group.items.length === 1 ? 'canción' : 'canciones'}{group.artist ? ` · ${group.artist}` : ''}</p>
                    </div>
                    <GroupStatus items={group.items} />
                  </div>
                  <ul className="tracks">
                    {group.items.map((item) => (
                      <li key={item.id} className={`track is-${item.status}`}>
                        <span className="track-name">
                          {item.title}
                          {item.artist ? <span className="track-artist">{item.artist}</span> : null}
                          {item.error ? <span className="track-error">{item.error}</span> : null}
                        </span>
                        <span className="track-meta">
                          {item.duration ? `${fmtTime(item.duration)} · ` : ''}
                          {fmtSize(item.file.size)}
                        </span>
                        <span className={`chip chip-${item.status}`}>
                          {item.status === 'done' && 'En ONDA'}
                          {item.status === 'uploading' && 'Subiendo…'}
                          {item.status === 'error' && 'Error'}
                          {item.status === 'queued' && 'En espera'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>

            <div className="submit-bar">
              <div className="submit-info">
                <div className="progress" aria-hidden="true">
                  <span style={{ width: `${progress}%` }} />
                </div>
                <p>
                  {busy
                    ? `${phase} ${stats.done + stats.error}/${stats.total}`
                    : stats.done === stats.total && stats.total
                      ? 'Todo está en ONDA.'
                      : `${stats.queued} en espera${stats.error ? ` · ${stats.error} con error` : ''}`}
                </p>
              </div>
              {busy ? (
                <button className="btn btn-danger" type="button" onClick={handleStop} disabled={stopRef.current}>
                  {stopRef.current ? 'Deteniendo…' : 'Detener'}
                </button>
              ) : null}
              <button
                className="btn btn-primary"
                type="button"
                onClick={handleUpload}
                disabled={busy || !stats.total || stats.total === stats.done}
              >
                {uploadLabel}
              </button>
            </div>

            {summary ? (
              <div className={`summary${summary.failed || summary.albumErrors ? ' has-errors' : ''}`}>
                <strong>
                  {summary.stopped
                    ? 'Subida detenida.'
                    : summary.failed || summary.albumErrors
                      ? 'Terminó con pendientes.'
                      : '¡Listo!'}
                </strong>{' '}
                {summary.uploaded} {summary.uploaded === 1 ? 'canción' : 'canciones'} en la biblioteca compartida
                {summary.failed ? `, ${summary.failed} sin subir` : ''}.
                {summary.failed || summary.albumErrors ? ' Pulsa el botón para reintentar.' : ''}{' '}
                <a href={ONDA_URL}>Abrir ONDA para escucharlas →</a>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="empty-note">
            <h2>Cómo se organiza</h2>
            <ul>
              <li><strong>Carpeta = álbum.</strong> El nombre de la carpeta es el nombre del álbum y la primera imagen que encuentre será la portada.</li>
              <li><strong>Artista y título</strong> salen del nombre del archivo (<code>Artista - Canción.mp3</code>); si no, el título es el nombre del archivo.</li>
              <li><strong>Sin repetir.</strong> Si una canción ya existe en ONDA con el mismo título y artista, se omite.</li>
              <li><strong>Compartido.</strong> Lo que subas queda visible para todas las cuentas de ONDA, en cualquier dispositivo.</li>
            </ul>
          </section>
        )}
      </main>

      <footer className="footer">
        <span>ONDA · almacén</span>
        <span>El audio se guarda en Firebase Storage y los metadatos en Firestore.</span>
      </footer>
    </div>
  );
}

function GroupStatus({ items }) {
  const done = items.filter((item) => item.status === 'done').length;
  const errors = items.filter((item) => item.status === 'error').length;
  if (!done && !errors) return <span className="chip chip-queued">Por subir</span>;
  if (errors) {
    return (
      <span className="chip chip-error">
        {done}/{items.length} · {errors} error{errors === 1 ? '' : 'es'}
      </span>
    );
  }
  return <span className="chip chip-done">{done}/{items.length} en ONDA</span>;
}

function CoverThumb({ file, name }) {
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!file) {
      setUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  if (url) return <img className="cover" src={url} alt="" />;
  return (
    <div className="cover cover-fallback" style={{ '--hue': hueOf(name) }}>
      {initialsOf(name)}
    </div>
  );
}
