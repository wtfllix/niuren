import Image from "next/image";

export function JourneySharedDecoration() {
  return (
    <>
      <div className="journey-shared-decor" aria-hidden="true">
        {/* 顶部天空与水彩晨雾层：从页面最顶部 (top: 0) 连续铺展 */}
        <div className="journey-world-sky" />
        {/* 底部复用主页正式手绘田园世界背景 (/images/home-meadow-footer.webp) */}
        <div className="journey-world-meadow" />
      </div>

      {/* 左右上角正式手绘花枝前景装饰：固定于 Journey 页面左右上角，不阻挡任何交互 */}
      <div className="journey-corner-layer" aria-hidden="true">
        <Image
          src="/images/journey/shared/corner-top-left.webp"
          alt=""
          width={880}
          height={495}
          sizes="(max-width: 600px) 150px, 370px"
          className="journey-corner-decor is-left"
          priority
        />
        <Image
          src="/images/journey/shared/corner-top-right.webp"
          alt=""
          width={880}
          height={589}
          sizes="(max-width: 600px) 132px, 360px"
          className="journey-corner-decor is-right"
          priority
        />
      </div>
    </>
  );
}
