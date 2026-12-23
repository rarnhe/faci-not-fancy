import type {Directory} from './browser-fs.ts';
const mode = {mode: 'readwrite'} as const;
async function remember(dir?: Directory): Promise<Directory | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('FACInotFancy', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('projects');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<Directory | undefined>((resolve, reject) => {
      const tx = db.transaction('projects', dir ? 'readwrite' : 'readonly');
      const store = tx.objectStore('projects'),
        key = location.pathname;
      const req = dir ? store.put(dir, key) : store.get(key);
      tx.oncomplete = () => resolve(dir ?? req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function openWorkspace(): Promise<Directory> {
  const picker = (window as Window & {showDirectoryPicker?: (options: object) => Promise<Directory>})
    .showDirectoryPicker;
  const button = document.createElement('button');
  button.id = 'open-project';
  button.className = 'scene-trigger';
  button.type = 'button';
  button.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"
    fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M2 18V6a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2v2"/>
    <path d="M2 18l2.5-7H23l-2.6 7.5A2 2 0 0 1 18.5 20H4a2 2 0 0 1-2-2Z"/>
  </svg>`;
  function projectLabel(label: string) {
    button.title = label;
    button.setAttribute('aria-label', label);
  }
  projectLabel('打开工程');
  const triggers = ['cad-operation-label', 'scene-save-trigger'].map(
    (id) => document.getElementById(id) as HTMLButtonElement,
  );
  for (const trigger of triggers) trigger.disabled = true;
  document.getElementById('reset-view')!.after(button);
  const note = document.createElement('div');
  note.setAttribute('role', 'status');
  note.style.cssText =
    'position:fixed;bottom:12px;left:12px;z-index:90;background:white;color:#913617;padding:8px;border-radius:6px';
  note.hidden = true;
  document.body.append(note);
  const warn = (s: string) => {
    note.hidden = false;
    note.textContent = s;
  };
  if (!picker) {
    button.disabled = true;
    warn('请使用支持目录读写的桌面版 Chrome 或 Edge。');
    return new Promise(() => {});
  }
  button.disabled = true;
  const previous = await remember().catch(() => undefined);
  button.disabled = false;
  const resume = document.createElement('button');
  resume.type = 'button';
  resume.className = 'scene-trigger';
  resume.id = 'resume-project';
  return new Promise((resolve) => {
    let opened = false;
    const use = async (dir: Directory, save: boolean) => {
      if (save) await remember(dir).catch(() => warn('无法记住目录，下次请重新选择。'));
      resume.remove();
      projectLabel('切换工程');
      if (opened) {
        // Reload only after confirming that the new directory was persisted.
        if (
          await remember()
            .then((d) => d?.isSameEntry(dir))
            .catch(() => false)
        )
          location.reload();
        else warn('无法记住新目录，请刷新后重新选择。');
        return;
      }
      for (const trigger of triggers) trigger.disabled = false;
      opened = true;
      resolve(dir);
    };
    function action(fn: () => Promise<void>) {
      button.disabled = resume.disabled = true;
      note.hidden = true;
      fn()
        .catch((e) => {
          if (e.name !== 'AbortError') warn(String(e));
        })
        .finally(() => {
          button.disabled = resume.disabled = false;
        });
    }
    button.onclick = () => action(async () => use(await picker.call(window, {...mode, id: 'FACInotFancy'}), true));
    if (previous)
      action(async () => {
        if ((await previous.queryPermission(mode)) === 'granted') {
          await use(previous, false);
        } else {
          resume.textContent = '恢复授权 · ' + previous.name;
          button.after(resume);
          resume.onclick = () =>
            action(async () => {
              if ((await previous.requestPermission(mode)) === 'granted') await use(previous, false);
              else warn('未授予读写权限，请重新选择工程。');
            });
        }
      });
  });
}
