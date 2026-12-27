import { notFound } from 'next/navigation';
import { AreaView } from '@/components/atelie/area-view';
import { AREAS } from '@/lib/atelie/areas';

export default async function AteliePage({ params }: { params: Promise<{ area: string }> }) {
  const { area } = await params;
  if (!Object.hasOwn(AREAS, area)) notFound();
  return <AreaView key={area} slug={area} />;
}
