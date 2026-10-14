"use client";
import Image from "next/image";
import { useState } from "react";
import { ShoppingBag } from "lucide-react";
export function CompanionProductImage({ src, name }: { src: string; name: string }) {
  return <ProductImage key={src} src={src} name={name} />;
}
function ProductImage({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return <div className="companion-product-image">
    {failed || !src ? <span className="companion-product-placeholder" role="img" aria-label={`${name}商品图暂不可用`}><ShoppingBag size={32} strokeWidth={1.2} /></span>
      : <Image src={src} alt={`${name}商品展示图`} width={640} height={640} unoptimized draggable={false} onError={() => setFailed(true)} />}
  </div>;
}
