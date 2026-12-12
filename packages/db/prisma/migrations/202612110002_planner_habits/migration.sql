-- CreateTable
CREATE TABLE `DailyNote` (
    `userId` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `body` TEXT NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`, `date`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Habit` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `description` VARCHAR(2000) NOT NULL,
    `startDate` DATE NOT NULL,
    `weekdays` TINYINT UNSIGNED NOT NULL,
    `archivedOn` DATE NULL,

    INDEX `Habit_userId_archivedOn_idx`(`userId`, `archivedOn`),
    UNIQUE INDEX `Habit_userId_id_key`(`userId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `HabitLog` (
    `userId` CHAR(36) NOT NULL,
    `habitId` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `completedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `HabitLog_userId_date_idx`(`userId`, `date`),
    PRIMARY KEY (`userId`, `habitId`, `date`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `DailyNote` ADD CONSTRAINT `DailyNote_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Habit` ADD CONSTRAINT `Habit_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `HabitLog` ADD CONSTRAINT `HabitLog_userId_habitId_fkey` FOREIGN KEY (`userId`, `habitId`) REFERENCES `Habit`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;
