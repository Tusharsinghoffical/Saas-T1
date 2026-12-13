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

  // Standard Tailwind v3 height classes paired with width:auto to prevent clipping or distortion
  const fullSizeConfig = {
    xs: "h-7 sm:h-8 w-auto max-w-[140px]",
    sm: "h-9 sm:h-10 w-auto max-w-[180px]",
    md: "h-10 sm:h-11 w-auto max-w-[200px]",
    lg: "h-12 sm:h-14 w-auto max-w-[260px]",
    xl: "h-14 sm:h-16 w-auto max-w-[320px]",
  }[size];

  // Square .ONE mark sizes (valid Tailwind v3 classes)
  const markSizeConfig = {
    xs: "h-8 w-8",
    sm: "h-9 w-9",
    md: "h-10 w-10 sm:h-11 sm:w-11",
    lg: "h-12 w-12 sm:h-14 sm:w-14",
    xl: "h-16 w-16",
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
      className={`group inline-flex shrink-0 select-none items-center justify-center rounded-full bg-white p-0.5 shadow-xs ring-1 ring-slate-200/80 transition-transform duration-200 hover:scale-105 dark:ring-white/25 ${className}`}
      title="TASQ-ONE"
    >
      <Image
        src={imageSrc}
        alt={altText}
        width={intrinsicWidth}
        height={intrinsicHeight}
        className={`${markSizeConfig} rounded-full object-contain transition-all`}
        priority={shouldPrioritize}
      />
    </div>
  ) : (
    <div
      className={`group inline-flex shrink-0 select-none items-center transition-transform duration-200 hover:scale-[1.02] dark:rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1 dark:shadow-sm ${className}`}
    >
      <Image
        src={imageSrc}
        alt={altText}
        width={intrinsicWidth}
        height={intrinsicHeight}
        style={{ width: "auto" }}
        className={`${fullSizeConfig} object-contain transition-all`}
        priority={shouldPrioritize}
      />
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="inline-flex shrink-0 items-center focus:outline-none"
        title="TASQ-ONE Workspace"
      >
        {content}
      </Link>
    );
  }

  return content;
}
