import { ArrowUpRightIcon } from "@/components/icons";
import type { SocialLink } from "@/lib/types";

export function SocialLinks({ links }: { links: SocialLink[] }) {
  if (!links.length) return null;

  return (
    <div className="person-social-links" aria-label="社交账号">
      {links.map((link, index) => {
        const content = (
          <>
            <strong>{link.platform}</strong>
            <span>{link.handle}</span>
            {link.url ? <ArrowUpRightIcon /> : null}
          </>
        );

        return link.url ? (
          <a key={`${link.platform}-${link.handle}-${index}`} href={link.url} target="_blank" rel="noopener noreferrer">
            {content}
          </a>
        ) : (
          <span key={`${link.platform}-${link.handle}-${index}`}>{content}</span>
        );
      })}
    </div>
  );
}
