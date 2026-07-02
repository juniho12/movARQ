import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Spinner } from '../components/Loading';
import { Slideshow } from '../components/Slideshow';
import { loadPresentationSlides, type PresentationSlides } from '../lib/presentation';

export default function Present() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<PresentationSlides | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    supabase
      .from('presentations')
      .select('*')
      .eq('id', id)
      .single()
      .then(async ({ data: pres }) => {
        if (!active) return;
        if (!pres) {
          setNotFound(true);
          return;
        }
        const slides = await loadPresentationSlides(pres);
        if (active) setData(slides);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (notFound) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-black text-center">
        <p className="text-sm text-gray-400">Apresentação não encontrada.</p>
        <button
          onClick={() => navigate('/app/presentations')}
          className="text-sm text-white underline"
        >
          Voltar
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  return <Slideshow data={data} onExit={() => navigate('/app/presentations')} />;
}
