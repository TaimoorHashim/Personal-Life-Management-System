-- CreateTable
CREATE TABLE `Goal` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `description` TEXT NULL,
    `endDate` DATE NULL,
    `status` ENUM('ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `completedAt` DATETIME(3) NULL,
    `mode` ENUM('TASKS', 'MEASURABLE') NOT NULL DEFAULT 'TASKS',
    `current` DOUBLE NULL,
    `target` DOUBLE NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Goal_userId_status_endDate_idx`(`userId`, `status`, `endDate`),
    UNIQUE INDEX `Goal_userId_id_key`(`userId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `GoalMilestone` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `goalId` CHAR(36) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `dueDate` DATE NULL,
    `position` INTEGER NOT NULL DEFAULT 0,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `GoalMilestone_userId_dueDate_idx`(`userId`, `dueDate`),
    INDEX `GoalMilestone_userId_goalId_position_idx`(`userId`, `goalId`, `position`),
    UNIQUE INDEX `GoalMilestone_userId_goalId_id_key`(`userId`, `goalId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Goal` ADD CONSTRAINT `Goal_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `GoalMilestone` ADD CONSTRAINT `GoalMilestone_userId_goalId_fkey` FOREIGN KEY (`userId`, `goalId`) REFERENCES `Goal`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

