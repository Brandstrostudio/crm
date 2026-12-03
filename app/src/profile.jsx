// My profile: name and photo (the photo is shrunk to 128 px here, so the database keeps a small picture).
import React, { useState } from 'react';
import * as api from './api.js';
import { Icon, Field } from './ui.jsx';

const initials = s => (String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] || '').join('') || '?').toUpperCase();
export function Avatar({ name, src, size = 42, className = '' }) {
  return src ? <img className={'avatar img ' + className} src={src} alt="" style={{ width: size, height: size }} />
    : <div className={'avatar ' + className} aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size / 3) }}>{initials(name)}</div>;
}

function shrink(file) {
  return new Promise((res, rej) => {
    if (!/^image\//.test(file.type)) return rej(new Error('Choose a picture (JPG or PNG)'));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const n = 128, c = document.createElement('canvas'); c.width = n; c.height = n;
      const s = Math.min(img.width, img.height), g = c.getContext('2d');
      g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, n, n);   // square crop from the middle
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('This picture could not be opened')); };
    img.src = url;
  });
}

export function ProfilePanel({ profile, avatar, act, onClose }) {
  const [name, setName] = useState(profile.name), [pic, setPic] = useState(avatar || null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const changed = name.trim() !== profile.name || pic !== (avatar || null);
  const save = async () => {
    setBusy(true);
    const ok = await act(() => api.setMyProfile(name.trim() !== profile.name ? name.trim() : null, pic && pic !== avatar ? pic : null, !pic && !!avatar), 'Profile saved');
    setBusy(false); if (ok) onClose(true);
  };
  return (
    <div className="wk-overlay" role="dialog" aria-modal="true" aria-label="My profile">
      <div className="wk-panel" style={{ maxWidth: 460 }}>
        <div className="wk-panelhead"><button className="backbtn" onClick={() => onClose(false)}><Icon n="back" size={16} /> Back</button><h3>My profile</h3></div>
        <div className="pf-pic"><Avatar name={name} src={pic} size={96} />
          <div>
            <label className="btn ghost small pf-up">Choose photo<input type="file" accept="image/*" onChange={async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { setErr(''); setPic(await shrink(f)); } catch (x) { setErr(x.message); } }} /></label>
            {pic && <button className="lnk" onClick={() => setPic(null)}>Remove photo</button>}
          </div>
        </div>
        {err && <div className="warnbox">{err}</div>}
        <Field label="Name shown in the CRM"><input type="text" maxLength={40} value={name} onChange={e => setName(e.target.value)} /></Field>
        <div className="fine">Your photo and name appear on the leaderboard and across the CRM. Your login username does not change.</div>
        <button className="btn save" disabled={busy || !changed || name.trim().length < 2} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}
