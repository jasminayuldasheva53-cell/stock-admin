import { useEffect, useState } from 'react';
import Lottie from 'lottie-react';

/** Lottie JSON topilmasa yoki xato bo'lsa — hech narsa ko'rsatilmaydi (interfeys buzilmaydi) */
export default function LottieAnimation({ name = 'loader', className = 'h-24 w-24', loop = true }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let off = false;
    fetch(`/lottie/${name}.json`).then((r) => (r.ok ? r.json() : null)).then((j) => !off && setData(j)).catch(() => {});
    return () => { off = true; };
  }, [name]);
  if (!data) return <div className={className} />;
  return <Lottie animationData={data} loop={loop} className={className} />;
}
