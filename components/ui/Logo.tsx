"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";

export interface LogoProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  variant?: "full" | "mark" | "footer";
  collapsed?: boolean;
  href?: string | null;
  className?: string;
  priority?: boolean;
}

export function Logo({
  size = "md",
  variant = "full",
  collapsed = false,
  href = "/",
  className = "",
  priority,
}: LogoProps) {
  const isMark = collapsed || variant === "mark";
  const isFooter = !isMark && variant === "footer";
  const shouldPrioritize = priority ?? !isFooter;

  // Fluid, device-responsive sizing (scales smoothly across mobile, tablet, laptop, and desktop)
  const fullSizeConfig = {
    xs: "h-[clamp(1.5rem,3vw,2rem)] w-auto max-w-full",
    sm: "h-[clamp(1.75rem,3.5vw,2.5rem)] w-auto max-w-full",
    md: "h-[clamp(2rem,4vw,2.75rem)] w-auto max-w-full",
    lg: "h-[clamp(2.25rem,5vw,3.5rem)] w-auto max-w-full",
    xl: "h-[clamp(2.5rem,6vw,4rem)] w-auto max-w-full",
  }[size];

  // Fluid square .ONE mark sizes
  const markSizeConfig = {
    xs: "h-[clamp(1.75rem,4vw,2rem)] w-[clamp(1.75rem,4vw,2rem)]",
    sm: "h-[clamp(2rem,4.5vw,2.25rem)] w-[clamp(2rem,4.5vw,2.25rem)]",
    md: "h-[clamp(2.25rem,5vw,2.75rem)] w-[clamp(2.25rem,5vw,2.75rem)]",
    lg: "h-[clamp(2.75rem,6vw,3.5rem)] w-[clamp(2.75rem,6vw,3.5rem)]",
    xl: "h-[clamp(3.25rem,7vw,4rem)] w-[clamp(3.25rem,7vw,4rem)]",
  }[size];

  const imageSrc = isMark
    ? "/ONE_Mark.png"
    : isFooter
      ? "/ONE_Footer.png"
      : "/ONE_Header.png";
  const altText = isMark
    ? "TASQ-ONE Logomark"
    : isFooter
      ? "TASQ-ONE Footer Logo"
      : "TASQ-ONE Logo";

  const intrinsicWidth = isMark ? 183 : isFooter ? 460 : 465;
  const intrinsicHeight = isMark ? 183 : isFooter ? 199 : 198;

  const content = isMark ? (
    <div
      className={`group inline-flex min-w-0 max-w-full shrink-0 select-none items-center justify-center rounded-full bg-white p-0.5 shadow-xs ring-1 ring-slate-200/80 transition-transform duration-200 hover:scale-105 dark:ring-white/25 ${className}`}
      title="TASQ-ONE"
    >
      <Image
        src={imageSrc}
        alt={altText}
        width={intrinsicWidth}
        height={intrinsicHeight}
        className={`${markSizeConfig} rounded-full object-contain transition-all duration-200`}
        priority={shouldPrioritize}
      />
    </div>
  ) : (
    <div
      className={`group inline-flex min-w-0 max-w-full shrink select-none items-center transition-transform duration-200 hover:scale-[1.02] dark:rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1 dark:shadow-sm ${className}`}
    >
      <Image
        src={imageSrc}
        alt={altText}
        width={intrinsicWidth}
        height={intrinsicHeight}
        style={{ width: "auto" }}
        className={`${fullSizeConfig} object-contain transition-all duration-200`}
        priority={shouldPrioritize}
      />
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="inline-flex min-w-0 max-w-full items-center focus:outline-none"
        title="TASQ-ONE Workspace"
      >
        {content}
      </Link>
    );
  }

  return content;
}
