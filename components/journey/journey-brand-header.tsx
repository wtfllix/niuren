import Image from "next/image";

export function JourneyBrandHeader() {
  return (
    <header className="journey-brand-header">
      <div className="journey-brand-mark">
        <span className="journey-brand-mascot" aria-hidden="true">
          <Image
            src="/images/say-note-cow.png"
            alt=""
            width={44}
            height={36}
            sizes="44px"
            priority
          />
        </span>
        <div className="journey-brand-titles">
          <h1 className="journey-brand-name">三千牛棚 · 户外</h1>
          <span className="journey-brand-en" aria-hidden="true">
            NIU JOURNEY
          </span>
        </div>
      </div>
    </header>
  );
}
