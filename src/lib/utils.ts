import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function clientMode(): "convex" | "local" | "unconfigured" {
  if (process.env.NEXT_PUBLIC_DATA_MODE === "convex" && process.env.NEXT_PUBLIC_AUTH_MODE === "clerk") {
    return "convex";
  }
  if (process.env.NEXT_PUBLIC_DATA_MODE === "local") return "local";
  return "unconfigured";
}

export function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data?: { message?: string } }).data;
    if (data?.message) return data.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}
