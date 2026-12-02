// Runs in <head> before first paint. Must set exactly the same CSS variables as applyThemeToDocument() in lib/themeConfig.ts,
// otherwise the page paints with one palette and repaints with another after hydration (the "colour flash").
export const THEME_PREHYDRATE_SCRIPT = `(function(){try{
var d=document.documentElement;
d.classList.add('theme-preloading');
var m=localStorage.getItem('zecratary_theme_mode');
var day=m==='light'||m==='day';
d.classList.remove(day?'dark':'light');d.classList.add(day?'light':'dark');
var s=localStorage.getItem('zecratary_theme_colors')||localStorage.getItem('zecratary_theme_config');
var c=s?JSON.parse(s):null;
if(!c)return;
var p=c.primary||c.primaryColor||'#10b981';
var ph=c.primaryHover||'#059669';
var ac=c.accentEmerald||c.accentColor||c.accent||'#10b981';
var sbi=c.sidebarIconColor||c.sidebarIcon||ac;
var bg=c.backgroundColor||c.backgroundDark||'#070b13';
var card=c.cardBackground||c.cardDark||'#0f172a';
var bd=c.cardBorder||c.borderColor||'#1e293b';
var ts=c.textSecondary||'#94a3b8';
var tx=c.textColor||'#ffffff';
var set=function(k,v){d.style.setProperty(k,v)};
set('--color-primary',p);set('--color-primary-hover',ph);set('--color-accent',ac);set('--color-emerald',ac);set('--color-sidebar-icon',sbi);
if(day){bg='#f8fafc';card='#ffffff';bd='#e2e8f0';tx='#0f172a';ts='#64748b';set('--color-inner-dark','#f1f5f9');}
else{set('--color-inner-dark','#111726');}
set('--color-bg',bg);set('--color-background',bg);set('--color-bg-dark',bg);
set('--color-card',card);set('--color-card-dark',card);
set('--color-border',bd);set('--color-border-dark',bd);
set('--color-text',tx);set('--color-text-secondary',ts);
}catch(e){}})();`;
