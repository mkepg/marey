/*
 * Test driver for the draw list: plays the scene that marey_play_scene.c
 * binds for argv[1] ticks at argv[2] fps, then prints one line per drawn
 * object, in paint order:
 *
 *   <index> <kind> <a> <b> <c> <d> <tx> <ty> <alpha> <color> <point count>
 *
 * with every double written with 17 significant digits. Also checks the
 * storage-size contract: MAREY_STORAGE_SIZE equals marey_storage_size, and
 * one byte less is refused.
 */
#include <stdio.h>
#include <stdlib.h>

#include "marey.h"

extern const marey_scene *const marey_play_scenes[];
extern const uint32_t marey_play_scene_count;

static void print_item(void *ctx, const marey_draw_item *item) {
  (void)ctx;
  printf("%lu %d %.17g %.17g %.17g %.17g %.17g %.17g %.17g %ld %lu\n", (unsigned long)item->index,
         (int)item->object->kind, item->a, item->b, item->c, item->d, item->tx, item->ty, item->alpha,
         (long)item->color, (unsigned long)(item->points != NULL ? item->object->point_count : 0));
}

int main(int argc, char **argv) {
  const marey_scene *scene = marey_play_scenes[0];
  marey_player player;
  void *storage;
  unsigned long ticks, t;
  uint32_t fps;
  size_t size = marey_storage_size(scene);

  if (argc != 3) return 1;
  ticks = strtoul(argv[1], NULL, 10);
  fps = (uint32_t)strtoul(argv[2], NULL, 10);
  if (size != MAREY_STORAGE_SIZE(scene->object_count, scene->animation_count)) return 3;
  storage = malloc(size);
  if (storage == NULL) return 1;
  if (size > 0 && marey_init(&player, scene, storage, size - 1, fps, 1) != MAREY_ERR_STORAGE) return 4;
  if (marey_init(&player, scene, storage, size, fps, 1) != MAREY_OK) return 5;
  for (t = 0; t < ticks; t++) marey_tick(&player);
  marey_draw(&player, print_item, NULL);
  free(storage);
  return 0;
}
