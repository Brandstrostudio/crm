// Application shell: left sidebar on laptops/desktops (can be narrowed to icons), a menu drawer on phones and tablets.
import React, { useState, useEffect, useRef } from 'react';
import { Icon } from './ui.jsx';
import { Avatar } from './profile.jsx';

export const NAV_ICON = { monthly: 'star', arena: 'trophy', home: 'list', discovery: 'phone', projects: 'doc', leads: 'chat', quotes: 'rupee', assign: 'users', reports: 'note', team: 'users', today: 'clock', sales: 'star', hr: 'users' };
const initials = s => (String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] || '').join('') || '?').toUpperCase();

export function Shell({ tabs, tab, setTab, name, title, avatar, onProfile, badges = {}, bell, onRefresh, onSignOut, children }) {
  const [open, setOpen] = useState(false);
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('nav_mini') === '1'; } catch (e) { return false; } });
  const firstLink = useRef(null);
  useEffect(() => { try { localStorage.setItem('nav_mini', mini ? '1' : '0'); } catch (e) { /* ignore */ } }, [mini]);
  useEffect(() => {
    if (!open) return;
    const k = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', k); firstLink.current && firstLink.current.focus();
    return () => document.removeEventListener('keydown', k);
  }, [open]);
  const go = k => { setTab(k); setOpen(false); };
  return (
    <div className={'shell' + (mini ? ' mini' : '')}>
      <aside className={'side' + (open ? ' open' : '')} aria-label="Main menu">
        <div className="side-brand">
          <img className="side-logo" src="./logo-full.png" alt="Brandstro" /><img className="side-mark" src="./mark.png" alt="Brandstro" />
          <button className="side-mini" onClick={() => setMini(m => !m)} aria-label={mini ? 'Widen the menu' : 'Narrow the menu'} title={mini ? 'Widen the menu' : 'Narrow the menu'}><Icon n={mini ? 'fwd' : 'back'} size={16} /></button>
        </div>
        <nav className="side-nav">
          {tabs.map(([k, label], i) => (
            <button key={k} ref={i === 0 ? firstLink : null} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)} title={label}>
              <Icon n={NAV_ICON[k] || 'list'} /><span>{label}</span>{badges[k] ? <em aria-label={`${badges[k]} waiting`}>{badges[k]}</em> : null}
            </button>))}
        </nav>
        <div className="side-me">
          <button className="side-whobtn" onClick={() => { setOpen(false); onProfile && onProfile(); }} title="My profile" aria-label="My profile: name and photo">
            <Avatar name={name} src={avatar} size={42} />
            <span className="side-who"><b>{name}</b><small>{title}</small></span>
          </button>
          <div className="side-tools">
            {bell}
            <button className="round" aria-label="Refresh" title="Refresh" onClick={onRefresh}><Icon n="refresh" /></button>
            <button className="round" aria-label="Sign out" title="Sign out" onClick={onSignOut}><Icon n="out" /></button>
          </div>
        </div>
      </aside>
      {open && <div className="side-shade" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="main">
        <header className="mtop">
          <button className="round" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><Icon n="menu" /></button>
          <img className="mtop-mark" src="./mark.png" alt="Brandstro" />
          <span className="mtop-title">{(tabs.find(t => t[0] === tab) || [])[1] || ''}</span>
          {bell}
          <button className="side-whobtn" onClick={onProfile} aria-label="My profile"><Avatar name={name} src={avatar} size={36} /></button>
        </header>
        {children}
      </div>
    </div>
  );
}
