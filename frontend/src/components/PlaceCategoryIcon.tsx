import {
  Briefcase,
  Coffee,
  Dumbbell,
  GraduationCap,
  Home,
  MapPin,
  ShoppingBag,
  Trees,
} from 'lucide-react';
import type { PlaceCategoryType } from '../types/conditions';

interface PlaceCategoryIconProps {
  category: PlaceCategoryType | string;
  className?: string;
}

/**
 * Renders a crisp Lucide icon for a saved place category (zero emojis).
 */
export function PlaceCategoryIcon({
  category,
  className = 'h-4 w-4 text-teal-300',
}: PlaceCategoryIconProps): JSX.Element {
  switch (category) {
    case 'home':
      return <Home aria-hidden="true" className={className} />;
    case 'office':
      return <Briefcase aria-hidden="true" className={className} />;
    case 'gym':
      return <Dumbbell aria-hidden="true" className={className} />;
    case 'school':
    case 'college_daycare':
      return <GraduationCap aria-hidden="true" className={className} />;
    case 'park':
      return <Trees aria-hidden="true" className={className} />;
    case 'cafe':
      return <Coffee aria-hidden="true" className={className} />;
    case 'mall':
      return <ShoppingBag aria-hidden="true" className={className} />;
    default:
      return <MapPin aria-hidden="true" className={className} />;
  }
}
