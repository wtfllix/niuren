import Link from "next/link";
import type { Metadata } from "next";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: copy.seo.notFoundTitle,
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="shell not-found">
      <p className="eyebrow">{copy.notFound.eyebrow}</p>
      <strong>404</strong>
      <h1>{copy.notFound.title}</h1>
      <p>{copy.notFound.description}</p>
      <Link href="/" className="primary-button inline">{copy.notFound.button}</Link>
    </div>
  );
}
