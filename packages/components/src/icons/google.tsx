"use client";

import { useId } from "react";

export interface GoogleIconProps {
  className?: string;
}

/**
 * Google's official multi-color "G" mark. Path data matches Wikimedia
 * Commons' canonical `Google "G" logo.svg` (Google's own trademark file,
 * commons.wikimedia.org/wiki/File:Google_%22G%22_Logo.svg) and n8n's
 * `GoogleOAuth2Api` credential icon (github.com/n8n-io/n8n) byte-for-byte -
 * cross-checked, not taken from either source alone. Brand colors and usage
 * per developers.google.com/identity/branding-guidelines.
 */
export function GoogleIcon({ className }: GoogleIconProps) {
  const clipPathId = useId();

  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 48 48"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <path
          d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z"
          id={clipPathId}
        />
      </defs>
      <clipPath id={`${clipPathId}-clip`}>
        <use href={`#${clipPathId}`} overflow="visible" />
      </clipPath>
      <path
        clipPath={`url(#${clipPathId}-clip)`}
        d="M0 37V11l17 13z"
        fill="#FBBC05"
      />
      <path
        clipPath={`url(#${clipPathId}-clip)`}
        d="m0 11 17 13 7-6.1L48 14V0H0z"
        fill="#EA4335"
      />
      <path
        clipPath={`url(#${clipPathId}-clip)`}
        d="m0 37 30-23 7.9 1L48 0v48H0z"
        fill="#34A853"
      />
      <path
        clipPath={`url(#${clipPathId}-clip)`}
        d="M48 48 17 24l-4-3 35-10z"
        fill="#4285F4"
      />
    </svg>
  );
}
