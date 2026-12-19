import { notFound } from 'next/navigation';
import BlenderHomePreview from './preview';

export default function LocalBlenderHomePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BlenderHomePreview />;
}
