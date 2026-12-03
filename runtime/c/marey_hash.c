/*
 * marey_hash.c: ECMAScript number formatting and the `frames` hash.
 *
 * Number formatting
 * -----------------
 * ECMA-262's Number::toString(x) picks the decimal digits s and exponent n
 * such that s x 10^(n-k) reads back as x, k (the number of digits) is as
 * small as possible, and, when more than one such s exists, the one closest
 * to x, or the even one of two equally close. It then lays the digits out by
 * n: plainly when -6 < n <= 21, with an exponent otherwise.
 *
 * The digits come from the free-format algorithm of Steele and White, in the
 * form Burger and Dybvig give it ("Printing Floating-Point Numbers Quickly
 * and Accurately", PLDI 1996, section 2), done in exact integer arithmetic on
 * fixed-size big integers. The value and the half-way points to its two
 * neighbours are held as exact ratios r/s, m+/s and m-/s, so every comparison
 * is exact. It generates digits until the rest of the value is within the
 * rounding interval, which yields the shortest digit string that reads back
 * as x, and its last digit is chosen to be the closer of the two candidates
 * when both read back (the even one on a tie). That is the rule
 * Number::toString states. A reader
 * rounds half to even, so the interval's ends are included when x's
 * significand is even, as in Number::toString's own reading step.
 *
 * It relies on nothing from the C library and on no floating-point
 * operation: the double's bits are copied into a uint64_t and everything
 * after that is integer arithmetic. It assumes only that double is IEEE-754
 * binary64, which marey_hash.c checks at compile time. It does not depend on
 * printf or strtod rounding correctly, which C99 recommends (7.19.6.1,
 * 7.20.1.3) but does not require.
 *
 * The frames hash
 * ---------------
 * `hashFrames` (src/compiler/export/frameHash.ts) is FNV-1a over
 * JSON.stringify(frames), one UTF-16 code unit at a time. The functions below
 * feed the same characters in the same order without building the text.
 */
#include "marey_hash.h"

#include <float.h>
#include <string.h>

#if FLT_RADIX != 2 || DBL_MANT_DIG != 53 || DBL_MAX_EXP != 1024 || DBL_MIN_EXP != -1021
#error "marey_hash.c needs double to be IEEE-754 binary64"
#endif

/* ------------------------------------------------------------------------ */
/* Fixed-size unsigned big integers, little-endian 32-bit limbs.             */
/*                                                                          */
/* The largest value the digit loop holds is below 2^1170 (r, scaled by up   */
/* to 10^324 for the smallest subnormal, times 10, then shifted by up to 59 */
/* bits), so 40 limbs (1280 bits) is enough.                                */

#define BN_LIMBS 40

typedef struct bn {
  uint32_t d[BN_LIMBS];
  int n; /* limbs in use; d[n..] are zero */
} bn;

static void bn_set_u64(bn *a, uint64_t v) {
  memset(a, 0, sizeof *a);
  a->d[0] = (uint32_t)v;
  a->d[1] = (uint32_t)(v >> 32);
  a->n = a->d[1] ? 2 : (a->d[0] ? 1 : 0);
}

static void bn_trim(bn *a) {
  while (a->n > 0 && a->d[a->n - 1] == 0) a->n--;
}

/* a *= 2^bits */
static void bn_shl(bn *a, int bits) {
  int limbs = bits / 32, rem = bits % 32, i;
  if (a->n == 0) return;
  if (rem == 0) {
    for (i = a->n - 1; i >= 0; i--) a->d[i + limbs] = a->d[i];
  } else {
    a->d[a->n + limbs] = a->d[a->n - 1] >> (32 - rem);
    for (i = a->n - 1; i > 0; i--) {
      a->d[i + limbs] = (a->d[i] << rem) | (a->d[i - 1] >> (32 - rem));
    }
    a->d[limbs] = a->d[0] << rem;
  }
  for (i = 0; i < limbs; i++) a->d[i] = 0;
  a->n += limbs + 1;
  bn_trim(a);
}

/* a *= m */
static void bn_mul_small(bn *a, uint32_t m) {
  uint64_t carry = 0;
  int i;
  for (i = 0; i < a->n; i++) {
    uint64_t p = (uint64_t)a->d[i] * m + carry;
    a->d[i] = (uint32_t)p;
    carry = p >> 32;
  }
  if (carry) a->d[a->n++] = (uint32_t)carry;
}

/* a *= 10^k */
static void bn_mul_pow10(bn *a, int k) {
  static const uint32_t small[9] = {1u, 10u, 100u, 1000u, 10000u, 100000u, 1000000u, 10000000u, 100000000u};
  while (k >= 9) {
    bn_mul_small(a, 1000000000u);
    k -= 9;
  }
  if (k > 0) bn_mul_small(a, small[k]);
}

static int bn_cmp(const bn *a, const bn *b) {
  int i;
  if (a->n != b->n) return a->n < b->n ? -1 : 1;
  for (i = a->n - 1; i >= 0; i--) {
    if (a->d[i] != b->d[i]) return a->d[i] < b->d[i] ? -1 : 1;
  }
  return 0;
}

/* out = a + b */
static void bn_add(bn *out, const bn *a, const bn *b) {
  int n = a->n > b->n ? a->n : b->n, i;
  uint64_t carry = 0;
  for (i = 0; i < n; i++) {
    uint64_t t = (uint64_t)a->d[i] + b->d[i] + carry;
    out->d[i] = (uint32_t)t;
    carry = t >> 32;
  }
  for (; i < BN_LIMBS; i++) out->d[i] = 0;
  out->n = n;
  if (carry) out->d[out->n++] = 1;
}

/* a -= b, where a >= b */
static void bn_sub(bn *a, const bn *b) {
  int i;
  uint64_t borrow = 0;
  for (i = 0; i < a->n; i++) {
    uint64_t t = (uint64_t)a->d[i] - b->d[i] - borrow;
    a->d[i] = (uint32_t)t;
    borrow = (t >> 32) & 1u;
  }
  bn_trim(a);
}

/* a -= q * b, where a >= q * b */
static void bn_sub_mul(bn *a, const bn *b, uint32_t q) {
  int i;
  uint64_t carry = 0, borrow = 0;
  for (i = 0; i < a->n; i++) {
    uint64_t p = (uint64_t)b->d[i] * q + carry;
    uint64_t t;
    carry = p >> 32;
    t = (uint64_t)a->d[i] - (uint32_t)p - borrow;
    a->d[i] = (uint32_t)t;
    borrow = (t >> 32) & 1u;
  }
  bn_trim(a);
}

/* ------------------------------------------------------------------------ */
/* Shortest digits.                                                         */

/*
 * Writes the shortest digits of the finite, positive double with
 * significand f and exponent e (value f x 2^e), and sets *point to n: the
 * value is 0.d1d2...dk x 10^n. Returns k.
 */
static int shortest_digits(uint64_t f, int e, int lower_gap_halved, char digits[20], int *point) {
  bn r, s, mp, mm_store, t;
  /* m- equals m+ except at a power of two, so it is only kept apart then. */
  bn *mm = lower_gap_halved ? &mm_store : &mp;
  int k, i, shift, count = 0;
  uint32_t top;
  int inclusive = (f & 1u) == 0;
  int bits = 0, p;

  /*
   * Burger and Dybvig's scaled start: r/s = x, and m+/s and m-/s are the
   * distances from x to the half-way points to its upper and lower
   * neighbours, everything multiplied by 2 so the half-way points are
   * integers. When x is a power of two (other than the smallest normal), its
   * lower neighbour is half as far away as its upper one.
   */
  if (e >= 0) {
    bn_set_u64(&r, f);
    bn_shl(&r, e + 1 + lower_gap_halved);
    bn_set_u64(&s, 2u);
    bn_shl(&s, lower_gap_halved);
    bn_set_u64(&mp, 1u);
    bn_shl(&mp, e + lower_gap_halved);
    bn_set_u64(&mm_store, 1u);
    bn_shl(&mm_store, e);
  } else {
    bn_set_u64(&r, f);
    bn_shl(&r, 1 + lower_gap_halved);
    bn_set_u64(&s, 1u);
    bn_shl(&s, 1 - e + lower_gap_halved);
    bn_set_u64(&mp, 1u);
    bn_shl(&mp, lower_gap_halved);
    bn_set_u64(&mm_store, 1u);
  }

  /*
   * Estimate n as ceil(p log10 2), where 2^p <= x < 2^(p+1). That is never
   * above n and at most one below it; the loop after it corrects it. For
   * 0 <= p <= 1650, floor(p log10 2) is (p * 78913) >> 18.
   */
  for (i = 0; i < 64 && (f >> i) != 0; i++) bits = i + 1;
  p = e + bits - 1;
  if (p > 0) {
    k = (int)(((long)p * 78913L) >> 18) + 1;
  } else if (p < 0) {
    k = -(int)(((long)-p * 78913L) >> 18);
  } else {
    k = 0;
  }
  if (k >= 0) {
    bn_mul_pow10(&s, k);
  } else {
    bn_mul_pow10(&r, -k);
    bn_mul_pow10(&mp, -k);
    if (mm != &mp) bn_mul_pow10(mm, -k);
  }
  for (;;) {
    int c;
    bn_add(&t, &r, &mp);
    c = bn_cmp(&t, &s);
    if (inclusive ? c < 0 : c <= 0) break;
    bn_mul_small(&s, 10u);
    k++;
  }

  /*
   * Shift everything left so s's top limb has its highest bit at bit 27.
   * Then r < 10 s fits in as many limbs as s, and r's top limb divided by
   * s's top limb plus one is the next digit or one less.
   */
  for (top = s.d[s.n - 1], i = 0; top != 0; top >>= 1) i++;
  shift = i <= 28 ? 28 - i : 60 - i;
  bn_shl(&r, shift);
  bn_shl(&s, shift);
  bn_shl(&mp, shift);
  if (mm != &mp) bn_shl(mm, shift);

  for (;;) {
    uint32_t q;
    int low, high, c;
    bn_mul_small(&r, 10u);
    bn_mul_small(&mp, 10u);
    if (mm != &mp) bn_mul_small(mm, 10u);
    q = r.n < s.n ? 0u : r.d[s.n - 1] / (s.d[s.n - 1] + 1u);
    if (q) bn_sub_mul(&r, &s, q);
    while (bn_cmp(&r, &s) >= 0) {
      bn_sub(&r, &s);
      q++;
    }
    /* low: the digits so far, ending in q, read back as x. */
    c = bn_cmp(&r, mm);
    low = inclusive ? c <= 0 : c < 0;
    /* high: the digits ending in q + 1 read back as x. */
    bn_add(&t, &r, &mp);
    c = bn_cmp(&t, &s);
    high = inclusive ? c >= 0 : c > 0;
    if (!low && !high) {
      digits[count++] = (char)('0' + q);
      continue;
    }
    if (low && high) {
      /*
       * Both read back: take the closer, and when x lies exactly half-way
       * between them, the even one, as Number::toString says. The
       * tie does occur: 1125899906842623.75 has the 17-digit neighbours
       * ...623.7 and ...623.8, both inside its rounding interval, and
       * JavaScript writes ...623.8.
       * The test corpus holds such ties.
       */
      bn_add(&t, &r, &r);
      c = bn_cmp(&t, &s);
      if (c > 0 || (c == 0 && (q & 1u))) q++;
    } else if (high) {
      q++;
    }
    digits[count++] = (char)('0' + q);
    break;
  }
  *point = k;
  return count;
}

size_t marey_fmt_double(double x, char out[32]) {
  uint64_t bits, mant;
  int biased, sign, n, k, i;
  char digits[20];
  char *o = out;

  memcpy(&bits, &x, sizeof bits);
  sign = (int)(bits >> 63);
  biased = (int)((bits >> 52) & 0x7ffu);
  mant = bits & ((((uint64_t)1) << 52) - 1u);

  if (biased == 0x7ff) {
    if (mant != 0) {
      memcpy(out, "NaN", 4);
      return 3;
    }
    if (sign) *o++ = '-';
    memcpy(o, "Infinity", 9);
    return (size_t)(o - out) + 8;
  }
  if ((bits << 1) == 0) sign = 0; /* -0 is written "0", as Number::toString says */
  if (sign) *o++ = '-';
  if ((bits << 1) == 0) {
    *o++ = '0';
    *o = 0;
    return (size_t)(o - out);
  }

  if (biased == 0) {
    k = shortest_digits(mant, -1074, 0, digits, &n);
  } else {
    k = shortest_digits(mant | (((uint64_t)1) << 52), biased - 1075, mant == 0 && biased > 1, digits, &n);
  }

  /* Number::toString's layout, chosen by n and k. */
  {
    int exponential = 0;
    if (n > 21) exponential = 1;  /* 1e21 and above */
    if (n <= -6) exponential = 1; /* below 1e-6 */
    if (exponential) {
      int ex = n - 1, len = 0;
      char ed[4];
      *o++ = digits[0];
      if (k > 1) {
        *o++ = '.';
        for (i = 1; i < k; i++) *o++ = digits[i];
      }
      *o++ = 'e';
      *o++ = ex < 0 ? '-' : '+';
      if (ex < 0) ex = -ex;
      do {
        ed[len++] = (char)('0' + ex % 10);
        ex /= 10;
      } while (ex);
      while (len) *o++ = ed[--len];
    } else if (k <= n) {
      for (i = 0; i < k; i++) *o++ = digits[i];
      for (i = k; i < n; i++) *o++ = '0';
    } else if (n > 0) {
      for (i = 0; i < n; i++) *o++ = digits[i];
      *o++ = '.';
      for (i = n; i < k; i++) *o++ = digits[i];
    } else {
      *o++ = '0';
      *o++ = '.';
      for (i = n; i < 0; i++) *o++ = '0';
      for (i = 0; i < k; i++) *o++ = digits[i];
    }
  }
  *o = 0;
  return (size_t)(o - out);
}

/* ------------------------------------------------------------------------ */
/* FNV-1a over UTF-16 code units.                                           */

static void fnv_unit(uint32_t *h, uint32_t unit) {
  *h ^= unit;
  *h *= MAREY_FNV_PRIME;
}

static void fnv_ascii(uint32_t *h, const char *s) {
  while (*s) fnv_unit(h, (unsigned char)*s++);
}

/* Decodes one well-formed UTF-8 code point at s[*i] and advances *i. */
static uint32_t utf8_next(const char *s, size_t len, size_t *i) {
  const unsigned char *u = (const unsigned char *)s;
  uint32_t c = u[*i];
  int extra = c < 0x80 ? 0 : c < 0xe0 ? 1 : c < 0xf0 ? 2 : 3;
  if (extra) c &= 0x3fu >> extra;
  (*i)++;
  while (extra-- > 0 && *i < len) c = (c << 6) | (u[(*i)++] & 0x3fu);
  return c;
}

static void fnv_code_point(uint32_t *h, uint32_t c) {
  if (c >= 0x10000u) {
    c -= 0x10000u;
    fnv_unit(h, 0xd800u + (c >> 10));
    fnv_unit(h, 0xdc00u + (c & 0x3ffu));
  } else {
    fnv_unit(h, c);
  }
}

void marey_fnv_text(uint32_t *h, const char *utf8, size_t len) {
  size_t i = 0;
  while (i < len) fnv_code_point(h, utf8_next(utf8, len, &i));
}

/*
 * JSON.stringify's QuoteJSONString: '"' and '\\' and the control characters
 * below U+0020 are escaped, the five with short forms as \b \t \n \f \r and
 * the rest as \u00XX in lower-case hex. Everything else passes through,
 * U+2028 and U+2029 included. (Lone surrogates, which it also escapes,
 * cannot occur in well-formed UTF-8.)
 */
void marey_fnv_json_string(uint32_t *h, const char *utf8, size_t len) {
  static const char hex[] = "0123456789abcdef";
  size_t i = 0;
  fnv_unit(h, '"');
  while (i < len) {
    uint32_t c = utf8_next(utf8, len, &i);
    switch (c) {
      case '"': fnv_ascii(h, "\\\""); break;
      case '\\': fnv_ascii(h, "\\\\"); break;
      case '\b': fnv_ascii(h, "\\b"); break;
      case '\t': fnv_ascii(h, "\\t"); break;
      case '\n': fnv_ascii(h, "\\n"); break;
      case '\f': fnv_ascii(h, "\\f"); break;
      case '\r': fnv_ascii(h, "\\r"); break;
      default:
        if (c < 0x20u) {
          fnv_ascii(h, "\\u00");
          fnv_unit(h, (unsigned char)hex[c >> 4]);
          fnv_unit(h, (unsigned char)hex[c & 0xfu]);
        } else {
          fnv_code_point(h, c);
        }
    }
  }
  fnv_unit(h, '"');
}

void marey_fnv_json_number(uint32_t *h, double x) {
  char text[32];
  uint64_t bits;
  memcpy(&bits, &x, sizeof bits);
  if (((bits >> 52) & 0x7ffu) == 0x7ffu) { /* NaN and the infinities: JSON.stringify writes null */
    fnv_ascii(h, "null");
    return;
  }
  marey_fmt_double(x, text);
  fnv_ascii(h, text);
}

/* ------------------------------------------------------------------------ */
/* JSON.stringify(frames), streamed.                                        */

void marey_frames_hash_begin(marey_frames_hash *fh) {
  fh->h = MAREY_FNV_OFFSET;
  fh->frames = 0;
  fh->objects = 0;
  fnv_unit(&fh->h, '[');
}

void marey_frames_hash_begin_frame(marey_frames_hash *fh, double index, double tick) {
  if (fh->frames++ > 0) fnv_unit(&fh->h, ',');
  fh->objects = 0;
  fnv_ascii(&fh->h, "{\"index\":");
  marey_fnv_json_number(&fh->h, index);
  fnv_ascii(&fh->h, ",\"tick\":");
  marey_fnv_json_number(&fh->h, tick);
  fnv_ascii(&fh->h, ",\"objects\":[");
}

void marey_frames_hash_object(marey_frames_hash *fh, const marey_object_state *o) {
  uint32_t *h = &fh->h;
  if (fh->objects++ > 0) fnv_unit(h, ',');
  fnv_ascii(h, "{\"id\":");
  marey_fnv_json_string(h, o->id, strlen(o->id));
  fnv_ascii(h, ",\"x\":");
  marey_fnv_json_number(h, o->x);
  fnv_ascii(h, ",\"y\":");
  marey_fnv_json_number(h, o->y);
  fnv_ascii(h, ",\"rotation\":");
  marey_fnv_json_number(h, o->rotation);
  fnv_ascii(h, ",\"scaleX\":");
  marey_fnv_json_number(h, o->scale_x);
  fnv_ascii(h, ",\"scaleY\":");
  marey_fnv_json_number(h, o->scale_y);
  fnv_ascii(h, ",\"alpha\":");
  marey_fnv_json_number(h, o->alpha);
  fnv_ascii(h, o->visible ? ",\"visible\":true" : ",\"visible\":false");
  fnv_ascii(h, ",\"color\":");
  if (o->color == MAREY_COLOR_NONE) {
    fnv_ascii(h, "null");
  } else {
    marey_fnv_json_number(h, (double)o->color);
  }
  fnv_unit(h, '}');
}

void marey_frames_hash_end_frame(marey_frames_hash *fh) {
  fnv_ascii(&fh->h, "]}");
}

uint32_t marey_frames_hash_end(marey_frames_hash *fh) {
  fnv_unit(&fh->h, ']');
  return fh->h;
}

void marey_hash_hex(uint32_t h, char out[9]) {
  static const char hex[] = "0123456789abcdef";
  int i;
  for (i = 7; i >= 0; i--) {
    out[i] = hex[h & 0xfu];
    h >>= 4;
  }
  out[8] = 0;
}
