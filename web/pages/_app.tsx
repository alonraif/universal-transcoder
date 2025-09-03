import type { AppProps } from "next/app";
import "../styles/globals.css"; // <-- this wires Tailwind in

export default function MyApp({ Component, pageProps }: AppProps) {
  return <Component {...pageProps} />;
}
