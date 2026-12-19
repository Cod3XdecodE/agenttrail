ALTER TABLE `sessions` ADD `input_tokens` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `output_tokens` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `cache_read_tokens` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `cache_write_tokens` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `reasoning_tokens` integer;