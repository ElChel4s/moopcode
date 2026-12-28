"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  FileText,
  LogOut,
  Shield,
  TrendingUp,
  Users,
} from "lucide-react";
import { logoutAction } from "@/modules/auth-rbac/actions";

interface RevolverPillar {
  href: string;
  label: string;
  mobileLabel: string;
  chamberClass: string;
  icon: ReactNode;
}

const PILLARS: readonly RevolverPillar[] = [
  {
    href: "/dashboard",
    label: "Seguridad",
    mobileLabel: "Inicio",
    chamberClass: "chamber-1",
    icon: <Shield className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />,
  },
  {
    href: "/lab",
    label: "Laboratorio",
    mobileLabel: "Lab",
    chamberClass: "chamber-2",
    icon: <Boxes className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />,
  },
  {
    href: "/quoter",
    label: "Cotizador",
    mobileLabel: "Cotizar",
    chamberClass: "chamber-3",
    icon: <FileText className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />,
  },
  {
    href: "/clients",
    label: "Clientes",
    mobileLabel: "Clientes",
    chamberClass: "chamber-4",
    icon: <Users className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />,
  },
  {
    href: "/finance",
    label: "Finanzas",
    mobileLabel: "Caja",
    chamberClass: "chamber-5",
    icon: <TrendingUp className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />,
  },
];

export function RevolverNavbar() {
  const pathname = usePathname();
  const router = useRouter();
  const navRef = useRef<HTMLElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [unreadQuotes, setUnreadQuotes] = useState(0);
  const [isLoggingOut, startLogoutTransition] = useTransition();

  useEffect(() => {
    let active = true;
    fetch("/api/admin/quotes?summary=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; unread_count?: number } | null) => {
        if (!active || !data?.ok) return;
        setUnreadQuotes(Number(data.unread_count ?? 0));
      })
      .catch(() => {
        /* silenciar errores de red en el badge */
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    function handleQuotesUpdated(event: Event) {
      const customEvent = event as CustomEvent<{ unreadCount?: number }>;
      if (typeof customEvent.detail?.unreadCount === "number") {
        setUnreadQuotes(Math.max(0, customEvent.detail.unreadCount));
      }
    }
    window.addEventListener("moopcode:quotes-updated", handleQuotesUpdated);
    return () => {
      window.removeEventListener("moopcode:quotes-updated", handleQuotesUpdated);
    };
  }, []);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent | TouchEvent) {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("click", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("click", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  function isPillarActive(href: string): boolean {
    if (href === "/dashboard") {
      return (
        pathname === "/dashboard" ||
        pathname === "/" ||
        pathname === "/security" ||
        pathname.startsWith("/security/")
      );
    }
    if (href === "/clients") {
      return (
        pathname === "/clients" ||
        pathname.startsWith("/clients/") ||
        pathname === "/quotes" ||
        pathname.startsWith("/quotes/")
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function handleNavigate(href: string) {
    setIsOpen(false);
    router.push(href);
  }

  function handleLogout() {
    setIsOpen(false);
    startLogoutTransition(async () => {
      await logoutAction();
    });
  }

  return (
    <>
      {/* Navegación Desktop: Tambor radial editorial (limpio y espaciado) */}
      <nav
        ref={navRef}
        aria-label="Navegación principal MoopCode"
        className={`revolver-dock hidden md:block ${isOpen ? "is-open" : ""}`}
      >
        <div className="revolver-hit-zone" />

        {/* Eje Central del Tambor */}
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label="Desplegar pilares de control"
          title="Desplegar pilares de control"
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen((prev) => !prev);
          }}
          className="revolver-core relative"
        >
          <svg
            width="32"
            height="32"
            viewBox="0 0 36 36"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="18"
              cy="18"
              r="14.5"
              stroke="#13191B"
              strokeWidth="1.2"
              strokeOpacity="0.3"
            />
            <circle cx="18" cy="18" r="3.1" fill="#832158" />
            <circle cx="18" cy="8.2" r="2.1" fill="#1E6F5C" />
            <circle cx="27.3" cy="14.9" r="2.1" fill="#1B4D6E" />
            <circle cx="23.8" cy="25.9" r="2.1" fill="#832158" />
            <circle cx="12.2" cy="25.9" r="2.1" fill="#1B4D6E" />
            <circle cx="8.7" cy="14.9" r="2.1" fill="#1E6F5C" />
          </svg>
          {unreadQuotes > 0 && !isOpen && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#832158] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums border border-[#F2F4F5]"
            >
              {unreadQuotes > 99 ? "99+" : unreadQuotes}
            </span>
          )}
        </button>

        {/* 5 recámaras orbitales */}
        {PILLARS.map(({ href, label, chamberClass, icon }) => {
          const active = isPillarActive(href);
          const showBadge = href === "/clients" && unreadQuotes > 0;
          return (
            <button
              key={href}
              type="button"
              onClick={() => handleNavigate(href)}
              aria-current={active ? "page" : undefined}
              aria-label={
                showBadge ? `${label} (${unreadQuotes} nuevas)` : label
              }
              className={`chamber-btn ${chamberClass} ${
                active ? "active-pillar" : ""
              }`}
            >
              {icon}
              {showBadge && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#832158] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums border border-[#F2F4F5]"
                >
                  {unreadQuotes > 99 ? "99+" : unreadQuotes}
                </span>
              )}
              <span className="chamber-label">
                {label}
                {showBadge ? ` (${unreadQuotes})` : ""}
              </span>
            </button>
          );
        })}

        {/* Botón discreto de salida separado con aire */}
        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          title="Cerrar sesión"
          aria-label="Cerrar sesión"
          className="absolute top-[86px] left-1/2 -translate-x-1/2 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-[#13191B]/14 bg-[#F8F9FA]/95 text-[#4B555B] transition-colors hover:border-[#832158]/60 hover:text-[#832158] disabled:opacity-50 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </nav>

      {/* Navegación Mobile: Barra inferior editorial fija, limpia y sin superposiciones */}
      <nav
        aria-label="Navegación móvil MoopCode"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-[#13191B]/14 bg-[#F2F4F5]/95 backdrop-blur-md px-1.5 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-6 gap-1 items-center max-w-lg mx-auto">
          {PILLARS.map(({ href, label, mobileLabel, icon }) => {
            const active = isPillarActive(href);
            const showBadge = href === "/clients" && unreadQuotes > 0;
            return (
              <button
                key={href}
                type="button"
                onClick={() => handleNavigate(href)}
                aria-current={active ? "page" : undefined}
                aria-label={
                  showBadge ? `${label} (${unreadQuotes} nuevas)` : label
                }
                className={`relative min-h-[48px] px-1 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#E6E8E9] text-[#832158] font-semibold"
                    : "text-[#4B555B] hover:text-[#13191B]"
                }`}
              >
                <span className="relative flex items-center justify-center">
                  {icon}
                  {showBadge && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#832158] text-white text-[9px] font-semibold flex items-center justify-center tabular-nums border border-[#F2F4F5]"
                    >
                      {unreadQuotes > 99 ? "99+" : unreadQuotes}
                    </span>
                  )}
                </span>
                <span className="leading-none truncate max-w-full">
                  {mobileLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            aria-label="Cerrar sesión"
            className="min-h-[48px] px-1 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[#4B555B] hover:text-[#832158] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.75} />
            <span className="leading-none">Salir</span>
          </button>
        </div>
      </nav>
    </>
  );
}
