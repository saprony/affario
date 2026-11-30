import Image from "next/image";

const socialProfiles = [
  {
    name: "Facebook",
    href: "https://www.facebook.com/affario.it",
    icon: "/social/facebook.svg",
  },
  {
    name: "TikTok",
    href: "https://www.tiktok.com/@affario",
    icon: "/social/tiktok.svg",
  },
  {
    name: "YouTube",
    href: "https://www.youtube.com/@affario_it",
    icon: "/social/youtube.svg",
  },
] as const;

export default function FooterSocialLinks() {
  return (
    <div className="flex flex-col items-center gap-3">
      <p className="font-bold text-slate-700">Seguici sui social</p>
      <nav aria-label="Profili social AFFARIO">
        <ul className="flex items-center justify-center gap-2">
          {socialProfiles.map((profile) => (
            <li key={profile.name}>
              <a
                href={profile.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${profile.name} di AFFARIO (si apre in una nuova scheda)`}
                className="inline-flex size-11 items-center justify-center rounded-full border border-emerald-800/20 bg-white/80 transition-colors hover:border-emerald-800/40 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-100"
              >
                <Image
                  src={profile.icon}
                  alt=""
                  aria-hidden="true"
                  width={24}
                  height={24}
                />
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
