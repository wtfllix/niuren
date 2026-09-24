import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProvinceDetail } from "@/components/niuzai-map/province-detail";
import { mockProvinceData } from "@/components/niuzai-map/mock-data";
import { provinceBySlug, provinces } from "@/components/niuzai-map/provinces";

type PageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return provinces.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const province = provinceBySlug.get(slug);
  if (!province) return {};
  return { title: `${province.fullName}｜牛崽地图`, description: `看看${province.fullName}的牛崽足迹。`, alternates: { canonical: `/map/${slug}` } };
}

export default async function ProvinceMapPage({ params }: PageProps) {
  const { slug } = await params;
  const province = provinceBySlug.get(slug);
  if (!province) notFound();
  const data = mockProvinceData.find((item) => item.province === province.province);
  if (!data) notFound();
  return <ProvinceDetail province={province} data={data} />;
}
