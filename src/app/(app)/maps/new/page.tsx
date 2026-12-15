import { redirect } from 'next/navigation';

export default function NewMapPage() { redirect('/maps?new=1'); }
