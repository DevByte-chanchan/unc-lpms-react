import { DataTypes } from 'sequelize';
import sequelize from './sequelize.js';

const AlignmentResult = sequelize.define('AlignmentResult', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    courseCode: {
        type: DataTypes.STRING(20),
        allowNull: false,
        field: 'course_code'
    },
    examPeriod: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'Midterm',
        field: 'exam_period'
    },
    iloId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: 'ilo_id'
    },
    scope: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'ilo'
    },
    attachmentId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'attachment_id'
    },
    contentHash: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: '',
        field: 'content_hash'
    },
    overallStatus: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'aligned',
        field: 'overall_status'
    },
    resultJson: {
        type: DataTypes.TEXT('long'),
        allowNull: false,
        field: 'result_json'
    }
}, {
    tableName: 'alignment_results',
    timestamps: true,
    updatedAt: 'updated_at',
    createdAt: 'created_at'
});

export default AlignmentResult;
