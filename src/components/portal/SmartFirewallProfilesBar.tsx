import { Gamepad2, MessageCircle, ShieldCheck, ShieldOff, Zap } from 'lucide-react';
import {
  FIREWALL_SMART_PROFILES,
  type FirewallProfileId,
} from '../../utils/firewallLogic';

interface SmartFirewallProfilesBarProps {
  activeProfileId: FirewallProfileId | null;
  isBusy: boolean;
  disabled?: boolean;
  onSelectProfile: (profileId: FirewallProfileId) => void;
}

function renderProfileIcon(id: FirewallProfileId) {
  switch (id) {
    case 'saver':
      return <Zap className="w-3.5 h-3.5 shrink-0" />;
    case 'chat-only':
      return <MessageCircle className="w-3.5 h-3.5 shrink-0" />;
    case 'gaming':
      return <Gamepad2 className="w-3.5 h-3.5 shrink-0" />;
    case 'allow-all':
    default:
      return <ShieldOff className="w-3.5 h-3.5 shrink-0" />;
  }
}

function getToneClasses(tone: 'cyan' | 'emerald' | 'amber' | 'slate', active: boolean): string {
  if (active) {
    switch (tone) {
      case 'cyan':
        return 'bg-gradient-to-l from-[#7C3AED]/15 to-[#A855F7]/10 dark:bg-[rgba(139,92,246,0.22)] border-purple-500/45 dark:border-[#D8B4FE]/45 text-purple-900 dark:text-white shadow-[var(--neu-inset-sm)]';
      default:
        return 'bg-[#E6ECF4] dark:bg-white/[0.12] border-white/70 dark:border-white/25 text-slate-900 dark:text-white shadow-[var(--neu-inset-sm)]';
    }
  }
  return 'bg-[#EEF2F8] dark:bg-[#202431] border-white/80 dark:border-white/[0.07] text-slate-700 dark:text-[#CBD5E1] shadow-[4px_4px_10px_rgba(163,177,198,0.38),-4px_-4px_10px_rgba(255,255,255,0.85)] dark:shadow-[4px_4px_10px_rgba(10,12,18,0.65),-3px_-3px_8px_rgba(48,54,74,0.28)] hover:border-purple-400/40 dark:hover:border-[#D8B4FE]/35';
}

export function SmartFirewallProfilesBar({
  activeProfileId,
  isBusy,
  disabled = false,
  onSelectProfile,
}: SmartFirewallProfilesBarProps) {
  return (
    <div
      data-testid="smart-firewall-profiles-bar"
      className="rounded-2xl nn-surface-midnight p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck className="w-4 h-4 text-purple-700 dark:text-[#C084FC] shrink-0" />
          <span className="text-xs font-black text-slate-900 dark:text-[#F4F7FB] truncate">
            ملفات الجدار الناري الذكية
          </span>
        </div>
        <span className="text-[10px] font-bold text-slate-500 dark:text-[#8E9BB0] shrink-0">
          تطبيق بنقرة واحدة
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {FIREWALL_SMART_PROFILES.map((profile) => {
          const isActive = activeProfileId === profile.id;
          return (
            <button
              key={profile.id}
              type="button"
              disabled={disabled || isBusy}
              aria-pressed={isActive}
              data-testid={`firewall-profile-btn-${profile.id}`}
              onClick={() => onSelectProfile(profile.id)}
              className={`min-h-[54px] px-2.5 py-2 rounded-xl border text-right flex flex-col justify-between gap-0.5 cursor-pointer transition-all disabled:opacity-55 ${getToneClasses(
                profile.tone,
                isActive
              )}`}
            >
              <span className="flex items-center gap-1.5 text-[11px] font-black leading-tight">
                {renderProfileIcon(profile.id)}
                <span className="truncate">{profile.titleAr}</span>
              </span>
              <span className="text-[9.5px] font-semibold opacity-80 leading-snug line-clamp-1">
                {profile.subtitleAr}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
