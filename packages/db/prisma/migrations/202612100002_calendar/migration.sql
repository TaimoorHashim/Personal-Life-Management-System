-- CreateTable
CREATE TABLE `CalendarCategory` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `color` CHAR(7) NOT NULL,
    `kind` ENUM('IMPORTANT', 'PERSONAL', 'WORK', 'STUDY', 'DEADLINE', 'MILESTONE', 'HOLIDAY', 'CUSTOM') NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `CalendarCategory_userId_id_key`(`userId`, `id`),
    UNIQUE INDEX `CalendarCategory_userId_name_key`(`userId`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CalendarMark` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `categoryId` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `label` VARCHAR(100) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CalendarMark_userId_categoryId_idx`(`userId`, `categoryId`),
    UNIQUE INDEX `CalendarMark_userId_date_categoryId_key`(`userId`, `date`, `categoryId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CalendarCategory` ADD CONSTRAINT `CalendarCategory_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CalendarMark` ADD CONSTRAINT `CalendarMark_userId_categoryId_fkey` FOREIGN KEY (`userId`, `categoryId`) REFERENCES `CalendarCategory`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Provision the standard categories for accounts created before Phase 3.
INSERT INTO CalendarCategory (id, userId, name, color, kind, createdAt, updatedAt)
SELECT UUID(), u.id, defaults.name, defaults.color, defaults.kind, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
FROM `User` u
CROSS JOIN (
    SELECT 'Important day' AS name, '#c23064' AS color, 'IMPORTANT' AS kind
    UNION ALL SELECT 'Personal event', '#7944cb', 'PERSONAL'
    UNION ALL SELECT 'Work', '#2965be', 'WORK'
    UNION ALL SELECT 'Study', '#117a88', 'STUDY'
    UNION ALL SELECT 'Deadline', '#bb4b12', 'DEADLINE'
    UNION ALL SELECT 'Goal milestone', '#346e35', 'MILESTONE'
    UNION ALL SELECT 'Holiday', '#a06b12', 'HOLIDAY'
) defaults;
