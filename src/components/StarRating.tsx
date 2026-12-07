import { Star } from 'lucide-react';

interface StarRatingProps {
  value: number;
  onChange: (rating: number) => void;
  size?: number;
}

export function StarRating({ value, onChange, size = 14 }: StarRatingProps) {
  return (
    <div className="star-rating" role="group" aria-label="Paper rating">
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= value;
        return (
          <button
            key={star}
            type="button"
            className={`star-btn ${filled ? 'filled' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange(star === value ? 0 : star);
            }}
            aria-label={`Rate ${star} of 5`}
            title={`Rate ${star} of 5 (click again to clear)`}
          >
            <Star
              size={size}
              strokeWidth={1.75}
              fill={filled ? 'currentColor' : 'none'}
            />
          </button>
        );
      })}
    </div>
  );
}
