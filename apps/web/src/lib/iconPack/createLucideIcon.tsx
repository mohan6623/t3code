import type { IconNode, LucideIcon, LucideProps } from "lucide-react";
import Icon from "lucide-react/dist/esm/Icon.js";
import { forwardRef, useSyncExternalStore } from "react";

import { activeIconPack, subscribeIconPack } from "./activeIconPack";

const PACK_STROKE_WIDTH = 1.75;

function pascalCase(name: string): string {
  return name.replace(/(?:^|-)(\w)/g, (_, first: string) => first.toUpperCase());
}

/** Stands in for lucide-react's own factory; see `vite/iconPack.ts`. */
export default function createLucideIcon(iconName: string, iconNode: IconNode): LucideIcon {
  const Component = forwardRef<SVGSVGElement, LucideProps>(({ className, ...props }, ref) => {
    const pack = useSyncExternalStore(subscribeIconPack, activeIconPack, activeIconPack);
    const packNode = pack?.get(iconName);
    return (
      <Icon
        ref={ref}
        iconNode={packNode ?? iconNode}
        className={className ? `lucide-${iconName} ${className}` : `lucide-${iconName}`}
        {...(packNode ? { strokeWidth: PACK_STROKE_WIDTH } : undefined)}
        {...props}
      />
    );
  });
  Component.displayName = pascalCase(iconName);
  return Component;
}
