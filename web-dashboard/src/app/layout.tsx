import type { Metadata } from 'next';
import 'maplibre-gl/dist/maplibre-gl.css';
import './globals.css';

const clientName = process.env.NEXT_PUBLIC_APP_CLIENT_NAME || 'Nora Elecciones';
const agentName = process.env.NEXT_PUBLIC_APP_AGENT_NAME || 'Nora';
const primaryColor = process.env.NEXT_PUBLIC_APP_PRIMARY_COLOR || '#1E40AF';

export const metadata: Metadata = {
  title: `${agentName} — ${clientName}`,
  description: `Centro de Comando Electoral y Rastreo GPS — ${clientName}`,
  manifest: '/manifest.json',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body
        style={{ ['--brand-primary' as string]: primaryColor }}
        className="min-h-screen bg-slate-950 text-slate-100 antialiased"
      >
        {children}
      </body>
    </html>
  );
}
