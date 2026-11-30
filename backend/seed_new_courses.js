import { Course, CourseOutcome, IloItem, TosStatus } from './models/index.js';
import { createItemsForCourse, getAssessmentTool } from './seed.js';
import { structureTopics } from './topics.js';

const newCourses = [
    { code: 'BSCS221L', name: 'Object-Oriented Programming',        status: 'pending',  assessmentName: 'Practical Exam', instructor: 'Monica Norton', learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS222L', name: 'Discrete Structures 2',              status: 'returned', assessmentName: 'Written Exam',   instructor: 'Monica Norton', learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS312L', name: 'Information Management',             status: 'pending',  assessmentName: 'Midterm Exam',   instructor: 'Jake Peralta',  instructorIsProgramHead: true, learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS324L', name: 'Advanced Software Engineering',      status: 'returned', assessmentName: 'Periodic Exam',  instructor: 'Jake Peralta',  instructorIsProgramHead: true, learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS342L', name: 'Machine Learning Fundamentals',      status: 'pending',  assessmentName: 'Practical Exam', instructor: 'Monica Norton', learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS223L', name: 'Web Development II',                 status: 'approved', assessmentName: 'Midterm Exam',   instructor: 'Monica Norton', learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS314L', name: 'Data Communications',                status: 'approved', assessmentName: 'Written Exam',   instructor: 'Monica Norton', learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS323L', name: 'Systems Analysis and Design',        status: 'approved', assessmentName: 'Periodic Exam',  instructor: 'Monica Norton', learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS332L', name: 'Network Security',                   status: 'approved', assessmentName: 'Practical Exam', instructor: 'Jake Peralta',  instructorIsProgramHead: true, learningPlanApproved: true, examPeriod: 'Midterm' },
    { code: 'BSCS413L', name: 'Capstone Project 2',                 status: 'approved', assessmentName: 'Project',        instructor: 'Terry Jeffords', learningPlanApproved: true, examPeriod: 'Midterm' },
];

// Standard UNC Bloom alignment enforced on every CO:
//   ILO1 -> Remembering / Understanding (ALWAYS Objective-Type)
//   ILO2 -> Applying / Analyzing        (Non-Objective Task & Rubric)
//   ILO3 -> Evaluating / Creating       (Non-Objective Task & Rubric)
const courseData = [
    {
        courseCode: 'BSCS221L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Apply object-oriented programming principles using Java to build modular software components.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Classes, Objects, and Constructors in Java',
                    'Inheritance and Polymorphism Hierarchies',
                    'Encapsulation, Access Modifiers, and Interfaces',
                    'Abstract Classes and Composition',
                    'Software Design Patterns (Singleton, Factory, Observer)'
                ]),
                ilos: [
                    { description: 'Explain core OOP concepts including classes, objects, inheritance, and polymorphism in Java.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement encapsulation and abstraction using access modifiers and interfaces to analyze modular designs.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a modular Java solution applying Singleton, Factory, and Observer patterns.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Develop robust Java applications using exception handling, collections, and I/O streams.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Checked vs. Unchecked Exceptions in Java',
                    'Custom Exception Hierarchies',
                    'Java Collections Framework (List, Set, Map)',
                    'Functional Streams and Lambda Expressions',
                    'File I/O Streams, Serialization, and NIO'
                ]),
                ilos: [
                    { description: 'Describe checked and unchecked exceptions, Java collection interfaces, and I/O stream classes.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply exception handling and analyze data processing using Java Collections and Stream API.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Develop and evaluate a resilient Java application using file I/O streams and custom error recovery.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS222L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Apply set theory, logic, and proof techniques to solve discrete mathematics problems.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Propositional Logic and Logical Connectives',
                    'Predicate Logic and Quantifiers',
                    'Truth Tables and Logical Equivalences',
                    'Set Operations, Relations, and Functions',
                    'Direct Proof, Contradiction, and Mathematical Induction'
                ]),
                ilos: [
                    { description: 'Explain propositional and predicate logic notation, connectives, and quantifier rules.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Construct truth tables and analyze set relations, partial orders, and equivalence properties.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate flawed arguments and formulate valid mathematical proofs using contradiction and induction.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Apply graph theory and combinatorics to analyze networks and counting problems.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Graph Terminology, Degrees, and Isomorphism',
                    'Directed, Weighted, and Bipartite Graphs',
                    'Permutations, Combinations, and Pigeonhole Principle',
                    'Graph Connectivity, Paths, and Planarity',
                    'Graph Coloring and Scheduling Optimization'
                ]),
                ilos: [
                    { description: 'Identify graph types, degree sequences, isomorphism properties, and fundamental counting rules.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply permutations, combinations, and the pigeonhole principle to analyze discrete counting problems.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate graph representations and design a graph-coloring schedule for conflict-free optimization.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS312L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Design and implement relational databases using SQL and normalization techniques.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Relational Algebra and Schema Fundamentals',
                    'Functional Dependencies and BCNF Normalization',
                    'Advanced SQL Joins, CTEs, and Window Functions',
                    'Views, Stored Procedures, and Database Triggers',
                    'Database Integrity and Business Logic Encapsulation'
                ]),
                ilos: [
                    { description: 'Explain relational algebra concepts, functional dependencies, and normalization forms up to BCNF.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Construct advanced SQL queries using joins, CTEs, and window functions to analyze datasets.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate stored procedures, triggers, and views enforcing enterprise business rules.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Manage database transactions, concurrency, and security in multi-user environments.',
                totalItems: 25,
                topics: JSON.stringify([
                    'ACID Transactions and Isolation Levels',
                    'Concurrency Control and Deadlock Handling',
                    'Indexing Strategies and Query Optimization',
                    'Authentication and Role-Based Access Control (RBAC)',
                    'Database Auditing and High Availability'
                ]),
                ilos: [
                    { description: 'Describe ACID transaction guarantees, isolation levels, and database access control models.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply indexing strategies and analyze query plans to improve multi-user database performance.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a database concurrency, RBAC security, and auditing strategy.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS324L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Apply advanced software engineering methodologies to manage complex software projects.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Agile Ceremonies and Backlog Prioritization (MoSCoW/WSJF)',
                    'Scrum Velocity and Capacity Planning',
                    'Microservices, Event-Driven, and Domain-Driven Design',
                    'Static Analysis and Code Quality Metrics',
                    'Technical Debt Assessment and Refactoring Patterns'
                ]),
                ilos: [
                    { description: 'Explain Agile ceremonies, backlog prioritization frameworks, and software quality metrics.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply Scrum sprint planning and analyze monolithic versus microservices architectural trade-offs.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate static analysis findings and formulate an architectural refactoring proposal.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Implement DevOps practices including CI/CD, containerization, and infrastructure as code.',
                totalItems: 25,
                topics: JSON.stringify([
                    'CI/CD Pipeline Stages and Release Governance',
                    'Continuous Delivery vs. Continuous Deployment',
                    'Docker Containerization and Multi-Service Stacks',
                    'Kubernetes Orchestration and Rollout Strategies',
                    'Infrastructure as Code (Terraform, State Locking)'
                ]),
                ilos: [
                    { description: 'Distinguish CI/CD pipeline stages, continuous delivery versus deployment, and container fundamentals.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Configure automated CI/CD pipelines and analyze Kubernetes orchestration under availability constraints.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate deployment strategies and design an Infrastructure-as-Code provisioning architecture.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS342L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Apply supervised and unsupervised machine learning algorithms to solve prediction and clustering problems.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Machine Learning Workflow and Data Preprocessing',
                    'Linear Regression, Decision Trees, and SVMs',
                    'Bias-Variance Trade-Off and Model Complexity',
                    'K-Means, DBSCAN, and Hierarchical Clustering',
                    'Unsupervised Pattern Discovery and Evaluation'
                ]),
                ilos: [
                    { description: 'Explain data preprocessing steps, supervised versus unsupervised algorithms, and bias-variance concepts.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement regression and classification models and analyze feature scaling impacts on performance.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate clustering algorithms and design an end-to-end prediction and clustering pipeline.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Evaluate and optimize machine learning models using validation techniques and performance metrics.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Cross-Validation and Train/Validation/Test Splits',
                    'Classification Metrics (Accuracy, Precision, Recall, F1, AUC)',
                    'Hyperparameter Tuning (Grid Search, Random Search)',
                    'Overfitting, Regularization, and Dropout',
                    'Ensemble Methods (Random Forest, Gradient Boosting)'
                ]),
                ilos: [
                    { description: 'Describe cross-validation strategies, classification evaluation metrics, and regularization concepts.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply grid search and random search to analyze hyperparameter sensitivity in ML models.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate model generalization trade-offs and design a regularized ensemble solution mitigating overfitting.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO3',
                description: 'Evaluate machine learning models using appropriate metrics.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Regression and Classification Error Metrics',
                    'ROC Curves and Confusion Matrix Diagnostics',
                    'Systematic Hyperparameter Optimization'
                ]),
                ilos: [
                    { description: 'Explain classification and regression evaluation metrics and confusion matrix interpretations.', hours: 5, percentage: 50, items: 13 },
                    { description: 'Apply systematic hyperparameter optimization and analyze model validation curves.', hours: 5, percentage: 50, items: 12 }
                ]
            },
            {
                co: 'CO4',
                description: 'Deploy machine learning models to production.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Model Serialization and REST API Serving',
                    'Production Latency and Throughput Constraints',
                    'Data Drift Detection and Model Monitoring'
                ]),
                ilos: [
                    { description: 'Describe model serving architectures, REST API packaging, and data drift concepts.', hours: 5, percentage: 50, items: 13 },
                    { description: 'Implement a production model REST API and analyze live drift monitoring metrics.', hours: 5, percentage: 50, items: 12 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS223L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Build full-stack web applications using modern front-end frameworks and back-end APIs.',
                totalItems: 25,
                topics: JSON.stringify([
                    'React Hooks, Context API, and State Architecture',
                    'RESTful API Design with Node.js and Express',
                    'Middleware, Request Validation, and Error Handling',
                    'Authentication and Authorization (JWT, OAuth)',
                    'Full-Stack Security Best Practices'
                ]),
                ilos: [
                    { description: 'Explain React hooks, Context API state patterns, REST principles, and JWT authentication flows.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement RESTful Express endpoints and analyze React state synchronization with backend APIs.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a secure full-stack web application integrating JWT/OAuth authorization.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Deploy and maintain web applications using cloud services and modern deployment strategies.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Cloud Deployment Models (PaaS, Serverless, Containers)',
                    'Observability, Logging, and Metrics (Prometheus, Grafana)',
                    'Alerting and Incident Diagnostics',
                    'Canary Releases, Blue-Green, and Feature Flags',
                    'Production Reliability Engineering'
                ]),
                ilos: [
                    { description: 'Describe cloud hosting models, observability pillars, and progressive release strategies.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Configure application monitoring and analyze production logs and metrics to isolate bottlenecks.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate deployment risks and design a safe cloud rollout strategy using feature flags and canary releases.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS314L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Analyze data communication principles including signal transmission, modulation, and multiplexing.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Analog and Digital Signal Fundamentals',
                    'Amplitude, Frequency, and Phase Modulation (PSK, QAM)',
                    'Multiplexing Techniques (FDM, TDM, CDMA)',
                    'Transmission Impairments and Channel Capacity',
                    'Error Detection and Correction (Parity, CRC, Hamming)'
                ]),
                ilos: [
                    { description: 'Compare analog and digital transmission and explain AM, FM, PM, PSK, and QAM modulation.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Analyze FDM, TDM, and CDMA multiplexing efficiency and apply CRC/Hamming calculations.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate error-control schemes and design a reliable data link configuration for noisy channels.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Design and configure computer networks using routing, switching, and network protocols.',
                totalItems: 25,
                topics: JSON.stringify([
                    'IPv4/VLSM Subnetting and VLAN Segmentation',
                    'Static vs. Dynamic Routing Fundamentals',
                    'OSPF Link-State and BGP Path-Vector Routing',
                    'Wireshark Packet Inspection and Latency Analysis',
                    'Network Troubleshooting Methodology'
                ]),
                ilos: [
                    { description: 'Explain VLSM subnetting principles, VLAN tagging, and OSPF versus BGP routing concepts.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Configure VLSM subnets and dynamic routing tables and analyze packet forwarding paths.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate network performance from Wireshark captures and design a diagnostic remediation plan.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS323L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Analyze and document business requirements using structured and object-oriented analysis techniques.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Systems Analysis Lifecycle and Stakeholder Elicitation',
                    'Functional vs. Non-Functional Requirements',
                    'UML Use Case, Activity, and Sequence Modeling',
                    'State Machine Diagrams and Business Rules',
                    'Requirements Validation and Traceability Matrices'
                ]),
                ilos: [
                    { description: 'Explain requirements elicitation methods, stakeholder analysis, and UML behavioral diagram notations.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Construct UML use case, activity, and sequence diagrams to analyze business workflows.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Validate requirements completeness and create a traceability matrix with prototype review findings.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Design system architectures and create technical specifications for software solutions.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Architectural Styles (Layered, Client-Server, Microservices)',
                    'Quality Attributes (Scalability, Security, Maintainability)',
                    'API Contracts and Interface Specifications',
                    'Component and Deployment Modeling',
                    'Architecture Trade-Off Analysis Method (ATAM)'
                ]),
                ilos: [
                    { description: 'Describe major software architectural styles, quality attributes, and technical specification artifacts.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Analyze system quality requirements and construct API contracts and component specifications.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate architectural trade-offs using ATAM and design a complete system architecture blueprint.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS332L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Analyze network security threats and implement defense mechanisms using cryptographic techniques.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Network Attack Taxonomy (DoS, MITM, Spoofing, Phishing)',
                    'Symmetric Encryption (AES, Block Cipher Modes)',
                    'Asymmetric Cryptography (RSA, ECC) and Key Exchange',
                    'Cryptographic Hashing and Digital Signatures',
                    'Public Key Infrastructure (PKI) and X.509 Certificates'
                ]),
                ilos: [
                    { description: 'Identify common network attack vectors and explain symmetric, asymmetric, and PKI cryptographic concepts.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply AES, RSA, and hashing algorithms to analyze data confidentiality and integrity protection.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate authentication vulnerabilities and design a PKI certificate and digital signature workflow.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Configure and manage security infrastructure including firewalls, IDS/IPS, and VPNs.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Stateful Firewalls and Perimeter ACL Policies',
                    'Intrusion Detection and Prevention (Snort IDS/IPS)',
                    'Alert Tuning and False-Positive Analysis',
                    'IPsec and TLS VPN Tunneling Protocols',
                    'Zero-Trust Network Architecture'
                ]),
                ilos: [
                    { description: 'Explain firewall filtering modes, IDS/IPS detection mechanisms, and IPsec/TLS VPN protocols.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Configure firewall ACLs and analyze Snort IDS alerts to tune intrusion detection accuracy.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate perimeter security controls and design a zero-trust VPN deployment architecture.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS413L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Plan and execute a capstone software project using professional project management methodologies.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Project Charter, Scope, and Success Criteria',
                    'Work Breakdown Structure (WBS) and Scheduling',
                    'Risk Identification and Mitigation Registers',
                    'Agile Sprint Execution and Velocity Tracking',
                    'Stakeholder Reviews and Governance'
                ]),
                ilos: [
                    { description: 'Explain project charter components, WBS principles, risk registers, and Agile governance practices.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Construct a Work Breakdown Structure and analyze project risks and resource allocations.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate sprint execution progress and formulate an adaptive project delivery plan.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Develop and present a complete software solution with documentation and user training materials.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Software Architecture Compliance and Coding Standards',
                    'Test-Driven Verification and Deployment Readiness',
                    'System Architecture and API Technical Documentation',
                    'End-User Manuals and Training Guides',
                    'Capstone Oral Defense and Stakeholder Demonstration'
                ]),
                ilos: [
                    { description: 'Describe software quality standards, technical documentation structures, and capstone defense criteria.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply coding standards and analyze test coverage while compiling technical and API documentation.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate final system readiness and create a complete capstone solution and stakeholder defense.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    }
];

async function seedNewCourses() {
    await Course.bulkCreate(newCourses);

    const statusesToCreate = [];
    for (const c of newCourses) {
        const s = { courseCode: c.code, status: c.status, examPeriod: c.examPeriod || 'Midterm' };
        if (c.code === 'BSCS314L') {
            s.returnCount = 1;
            s.returnDates = JSON.stringify([new Date('2026-10-12T00:00:00.000Z').toISOString()]);
            s.returnedAt = new Date('2026-10-12T00:00:00.000Z');
            s.submittedAt = new Date('2026-10-14T00:00:00.000Z');
            s.approvedAt = new Date('2026-10-16T00:00:00.000Z');
        } else if (c.status === 'pending') s.submittedAt = new Date('2026-10-10');
        else if (c.status === 'returned') { s.submittedAt = new Date('2026-10-10'); s.returnedAt = new Date('2026-10-19'); }
        else if (c.status === 'approved') { s.submittedAt = new Date('2026-10-09'); s.approvedAt = new Date('2026-10-16'); }
        statusesToCreate.push(s);
    }
    await TosStatus.bulkCreate(statusesToCreate);

    for (const data of courseData) {
        for (const outcome of data.outcomes) {
            const created = await CourseOutcome.create({
                co: outcome.co,
                description: outcome.description,
                totalItems: outcome.totalItems,
                courseCode: data.courseCode,
                topics: structureTopics(outcome.topics)
            });
            if (outcome.ilos && outcome.ilos.length) {
                await IloItem.bulkCreate(
                    outcome.ilos.map((ilo, idx) => ({
                        ...ilo,
                        coId: created.id,
                        assessmentTool: getAssessmentTool(data.courseCode, outcome.co, idx)
                    }))
                );
            }
        }
    }

    const codes = newCourses.map(c => c.code);
    for (const code of codes) {
        await createItemsForCourse(code);
        console.log(`  Seeded items for ${code}`);
    }

    console.log('New courses seeded successfully');
}

export { seedNewCourses, newCourses, courseData };
