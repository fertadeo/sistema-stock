import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/', '/recuperar-password'];

const getRole = (request: NextRequest) => request.cookies.get('user_role')?.value || null;

export default function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get('token');
  const role = getRole(request);

  if (PUBLIC_PATHS.includes(pathname)) {
    if (token && pathname === '/') {
      const destination = role === 'repartidor' ? '/repartidor/rapido' : '/home';
      return NextResponse.redirect(new URL(destination, request.url));
    }
    return NextResponse.next();
  }

  if (!token) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  if (role === 'repartidor') {
    if (pathname.startsWith('/repartidor')) {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL('/repartidor/rapido', request.url));
  }

  // El mapa de zonas no se abre: Google Maps queda bloqueado por costos.
  if (pathname === '/zonasyrepartos' || pathname.startsWith('/zonasyrepartos/')) {
    return NextResponse.redirect(new URL('/home', request.url));
  }

  if (pathname.startsWith('/salubridad')) {
    if (role !== 'superadmin') {
      return NextResponse.redirect(new URL('/home', request.url));
    }
  }

  if (pathname.startsWith('/centro-cuentas') || pathname.startsWith('/usuarios') || pathname.startsWith('/reportes')) {
    if (role !== 'admin' && role !== 'superadmin') {
      return NextResponse.redirect(new URL('/home', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/home',
    '/clientes/:path*',
    '/productos/:path*',
    '/ventas/:path*',
    '/zonasyrepartos/:path*',
    '/metricas/:path*',
    '/reportes/:path*',
    '/salubridad/:path*',
    '/centro-cuentas/:path*',
    '/usuarios/:path*',
    '/repartidor/:path*',
  ],
};
