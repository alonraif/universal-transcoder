export default function Home() {
  return <div style={{padding:20}}>
    Frontend running. API: {process.env.NEXT_PUBLIC_API_BASE}
  </div>;
}
