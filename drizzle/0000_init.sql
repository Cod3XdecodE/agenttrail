CREATE TABLE `commands` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`event_id` text NOT NULL,
	`tool_use_id` text,
	`command` text NOT NULL,
	`description` text,
	`timestamp` text,
	`exit_code` integer,
	`is_error` integer,
	`output` text,
	`duration_ms` integer,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `commands_session_idx` ON `commands` (`session_id`);--> statement-breakpoint
CREATE INDEX `commands_timestamp_idx` ON `commands` (`timestamp`);--> statement-breakpoint
CREATE INDEX `commands_tool_use_idx` ON `commands` (`tool_use_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`timestamp` text,
	`category` text NOT NULL,
	`tool_name` text,
	`tool_use_id` text,
	`status` text,
	`summary` text NOT NULL,
	`details_json` text,
	`is_sidechain` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `events_session_seq_idx` ON `events` (`session_id`,`seq`);--> statement-breakpoint
CREATE INDEX `events_timestamp_idx` ON `events` (`timestamp`);--> statement-breakpoint
CREATE INDEX `events_category_idx` ON `events` (`category`);--> statement-breakpoint
CREATE INDEX `events_tool_use_idx` ON `events` (`tool_use_id`);--> statement-breakpoint
CREATE TABLE `file_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`event_id` text NOT NULL,
	`path` text NOT NULL,
	`operation` text NOT NULL,
	`timestamp` text,
	`source` text NOT NULL,
	`diff_json` text,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `files_session_idx` ON `file_activities` (`session_id`);--> statement-breakpoint
CREATE INDEX `files_path_idx` ON `file_activities` (`path`);--> statement-breakpoint
CREATE INDEX `files_timestamp_idx` ON `file_activities` (`timestamp`);--> statement-breakpoint
CREATE TABLE `imports` (
	`id` text PRIMARY KEY NOT NULL,
	`file_name` text NOT NULL,
	`file_hash` text NOT NULL,
	`source` text NOT NULL,
	`adapter` text,
	`status` text NOT NULL,
	`sessions_count` integer DEFAULT 0 NOT NULL,
	`events_count` integer DEFAULT 0 NOT NULL,
	`new_events_count` integer DEFAULT 0 NOT NULL,
	`warnings_json` text DEFAULT '[]' NOT NULL,
	`error` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `imports_hash_idx` ON `imports` (`file_hash`);--> statement-breakpoint
CREATE INDEX `imports_created_idx` ON `imports` (`created_at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`external_id` text NOT NULL,
	`adapter` text NOT NULL,
	`title` text,
	`project_path` text,
	`git_branch` text,
	`agent_version` text,
	`model` text,
	`started_at` text,
	`ended_at` text,
	`is_demo` integer DEFAULT false NOT NULL,
	`last_import_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`last_import_id`) REFERENCES `imports`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_adapter_external_idx` ON `sessions` (`adapter`,`external_id`);--> statement-breakpoint
CREATE INDEX `sessions_started_idx` ON `sessions` (`started_at`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
