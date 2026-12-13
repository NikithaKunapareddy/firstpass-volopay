"use client";

import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";

export function AnimatedCounter({
  value,
  formatter,
}: {
  value: number;
  formatter: (v: number) => string;
}) {
  const [display, setDisplay] = useState(value);
  const objRef = useRef({ val: 0 });
  const mounted = useRef(false);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced) {
      setDisplay(value);
      objRef.current.val = value;
      return;
    }

    const startVal = mounted.current ? objRef.current.val : 0;
    mounted.current = true;
    objRef.current.val = startVal;

    const tween = gsap.to(objRef.current, {
      val: value,
      duration: 0.75,
      ease: "power2.out",
      onUpdate: () => setDisplay(objRef.current.val),
    });

    return () => {
      tween.kill();
    };
  }, [value]);

  return <>{formatter(display)}</>;
}
