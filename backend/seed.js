import process from 'process';
import { sequelize, Course, CourseOutcome, IloItem, TosStatus, AssessmentItem, IloAttachment, AlignmentResult } from './models/index.js';
import { structureTopics } from './topics.js';
import path from 'path';
import fsMod from 'fs';
import { seedNewCourses } from './seed_new_courses.js';
import { seedReturnedComments } from './seed_comments.js';
import { writeAssessmentPdf } from './utils/pdfGenerator.js';
import { BUILDER_SEED_ITEMS } from './seed_builder_items.js';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const courses = [
    { code: 'BSCS313L', name: 'Human & Computer Interaction', instructor: 'Monica Norton' },
    { code: 'BSCS212L', name: 'Web Development I', assessmentName: 'Written Exam', instructor: 'Monica Norton' },
    { code: 'BSCS111L', name: 'Fundamentals of Programming', assessmentName: 'Written Exam', instructor: 'Monica Norton' },
    { code: 'BSCS214L', name: 'Data Structures and Algorithms', assessmentName: 'Written Exam', instructor: 'Monica Norton' },
    { code: 'BSCS315L', name: 'Operating Systems', assessmentName: 'Periodic Exam', instructor: 'Rosa Diaz' },
    { code: 'BSCS321L', name: 'Database Management Systems', instructor: 'Monica Norton', learningPlanApproved: false },
    { code: 'BSCS322L', name: 'Software Engineering', assessmentName: 'Midterm Exam', instructor: 'Rosa Diaz' },
    { code: 'BSCS331L', name: 'Computer Networks', assessmentName: 'Periodic Exam', instructor: 'Terry Jeffords' },
    { code: 'BSCS341L', name: 'Artificial Intelligence', assessmentName: 'Written Exam', instructor: 'Monica Norton' },
    { code: 'BSCS351L', name: 'Cybersecurity Fundamentals', assessmentName: 'Midterm Exam', instructor: 'Rosa Diaz' }
];

const statuses = [
    { courseCode: 'BSCS313L', examPeriod: 'Midterm', status: 'draft' },
    { courseCode: 'BSCS212L', examPeriod: 'Midterm', status: 'draft' },
    { courseCode: 'BSCS111L', examPeriod: 'Midterm', status: 'draft' },
    { courseCode: 'BSCS214L', examPeriod: 'Midterm', status: 'returned', returnCount: 1, returnDates: JSON.stringify([new Date('2026-10-18').toISOString()]), submittedAt: new Date('2026-10-09'), returnedAt: new Date('2026-10-18') },
    { courseCode: 'BSCS315L', examPeriod: 'Midterm', status: 'approved', submittedAt: new Date('2026-10-09'), approvedAt: new Date('2026-10-16') },
    { courseCode: 'BSCS321L', examPeriod: 'Midterm', status: 'draft' },
    { courseCode: 'BSCS322L', examPeriod: 'Midterm', status: 'draft' },
    { courseCode: 'BSCS331L', examPeriod: 'Midterm', status: 'pending', submittedAt: new Date('2026-10-10') },
    { courseCode: 'BSCS341L', examPeriod: 'Midterm', status: 'pending', returnCount: 1, returnDates: JSON.stringify([new Date('2026-10-20').toISOString()]), submittedAt: new Date('2026-10-24'), returnedAt: new Date('2026-10-20') },
    { courseCode: 'BSCS351L', examPeriod: 'Midterm', status: 'draft' }
];

// Standard UNC Bloom alignment enforced on every CO:
//   ILO1 -> Remembering / Understanding (ALWAYS Objective-Type)
//   ILO2 -> Applying / Analyzing        (Non-Objective Task & Rubric)
//   ILO3 -> Evaluating / Creating       (Non-Objective Task & Rubric)
const courseData = [
    {
        courseCode: 'BSCS313L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Apply core concepts, theories, and principles of Human-Computer Interaction (HCI) in proposing a User Interface (UI) design using Figma.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Foundations of Human-Computer Interaction',
                    'Cognitive Psychology and Mental Models',
                    'User Research and Contextual Inquiry',
                    'Personas and Empathy Mapping',
                    'Information Architecture and Card Sorting'
                ]),
                ilos: [
                    { description: 'Explain foundational HCI principles, cognitive psychology concepts, and mental models in interactive systems.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Analyze user research findings to construct actionable user personas and empathy maps.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design an information architecture and evaluate navigation structures using card sorting techniques.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Apply User-Centered Design (UCD) principles and ISO 9241-210 standards to develop a User Experience (UX) design.',
                totalItems: 25,
                topics: JSON.stringify([
                    'User-Centered Design and ISO 9241-210 Standards',
                    'Nielsen 10 Usability Heuristics',
                    'Low-Fidelity Wireframing and User Flows',
                    'Gestalt Principles and Visual Hierarchy',
                    'Interactive Prototyping and Usability Evaluation'
                ]),
                ilos: [
                    { description: 'Describe User-Centered Design principles, ISO 9241-210 stages, and Nielsen usability heuristics.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply heuristic inspection and wireframing methods to analyze interface usability issues.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Create and evaluate an interactive UI prototype applying Gestalt principles and color theory.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS212L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Build responsive web pages using HTML5, CSS3, and JavaScript.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Semantic HTML5 Document Structure and Accessibility',
                    'CSS Box Model, Selectors, and Specificity',
                    'Responsive Layouts with Flexbox and CSS Grid',
                    'JavaScript DOM Manipulation and Events',
                    'Client-Side Form Validation and Accessibility Audits'
                ]),
                ilos: [
                    { description: 'Explain semantic HTML5 elements, CSS specificity rules, and web accessibility standards.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement responsive multi-viewport layouts using CSS Flexbox, Grid, and media queries.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Develop and evaluate an interactive web page using JavaScript DOM manipulation and event handling.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Develop client-side applications using modern JavaScript frameworks.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Component-Based UI Architecture and Props',
                    'Application State Management and Lifecycle',
                    'Client-Side Routing and Asynchronous Fetching',
                    'Error Handling and Loading States in SPAs',
                    'Front-End Performance Profiling and Optimization'
                ]),
                ilos: [
                    { description: 'Describe component-based architecture, unidirectional data flow, and client-side routing concepts.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement client-side routing, state updates, and asynchronous API data fetching in an SPA.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate and optimize front-end application performance using browser profiling tools.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS111L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Apply core programming concepts using Python to solve computational problems.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Variables, Data Types, and Control Structures',
                    'Flowcharts, Pseudocode, and Algorithm Logic',
                    'Functions, Scope, and Modular Programming',
                    'Lists, Tuples, Sets, and Dictionaries',
                    'Problem Decomposition and Code Quality'
                ]),
                ilos: [
                    { description: 'Identify Python syntax rules, data types, and control flow structures including sequence, selection, and iteration.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply modular functions and built-in data structures to solve structured computational problems.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a modular Python program organizing complex data with lists and dictionaries.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Develop small-scale programs following test-driven development.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Test-Driven Development (Red-Green-Refactor)',
                    'Writing Unit Tests and Assertions',
                    'File Input/Output and Persistent Storage',
                    'Exception Handling and Input Validation',
                    'Debugging and Defensive Programming'
                ]),
                ilos: [
                    { description: 'Explain test-driven development phases, file I/O modes, and exception handling mechanisms in Python.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement unit tests and persistent file read/write operations to verify program behavior.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Develop and validate a fault-tolerant Python application with structured exception handling and tests.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS214L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Analyze time and space complexity of algorithms.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Asymptotic Notation (Big-O, Big-Omega, Big-Theta)',
                    'Best, Average, and Worst-Case Complexity Analysis',
                    'Divide-and-Conquer Sorting (Mergesort, Quicksort)',
                    'Binary Search and Recurrence Relations',
                    'Recursion vs. Iteration Space-Time Trade-Offs'
                ]),
                ilos: [
                    { description: 'Identify and classify algorithm growth rates using Big-O, Big-Omega, and Big-Theta asymptotic notation.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement and analyze sorting and searching algorithms including quicksort, mergesort, and binary search.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate recursive versus iterative strategies and design an optimal sorting approach for given constraints.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Implement fundamental data structures and their operations.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Singly and Doubly Linked Lists',
                    'Stacks, Queues, and Sentinel Nodes',
                    'Hash Tables and Collision Resolution Strategies',
                    'Binary Search Trees and Balanced Trees',
                    'Graph Representations, BFS, DFS, and Shortest Path'
                ]),
                ilos: [
                    { description: 'Explain memory layout and operations of linked lists, stacks, queues, hash tables, and trees.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement pointer-based data structures and analyze hash collision resolution trade-offs.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate shortest-path algorithms and design a graph-based solution for a real-world routing problem.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS315L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Explain OS concepts including process management and memory hierarchy.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Operating System Architecture and Process States',
                    'Context Switching and Process Control Blocks',
                    'Paging, Segmentation, and Virtual Memory',
                    'Page Replacement Policies and Thrashing',
                    'Deadlock Prevention, Avoidance, and Detection'
                ]),
                ilos: [
                    { description: 'Describe process states, context switching mechanisms, and memory hierarchy fundamentals.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Analyze paging, segmentation, and virtual memory address translation schemes.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate deadlock prevention, avoidance, and detection strategies for concurrent operating systems.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Implement concurrency and IPC mechanisms.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Threads and Race Conditions',
                    'Mutexes, Semaphores, and Condition Variables',
                    'Inter-Process Communication (Pipes, Queues, Shared Memory)',
                    'CPU Scheduling (FCFS, SJF, Round Robin)',
                    'Concurrency Performance Evaluation'
                ]),
                ilos: [
                    { description: 'Explain thread synchronization primitives, IPC mechanisms, and CPU scheduling policies.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Implement synchronized multi-threaded programs and inter-process communication channels.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a CPU scheduling simulation comparing waiting and turnaround times.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS321L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Design relational database schemas using normalization and ER modeling.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Relational Database Fundamentals and Keys',
                    'Entity-Relationship Modeling and Cardinality',
                    'Functional Dependencies and Normalization (1NF–BCNF)',
                    'SQL Joins, Subqueries, and Aggregation',
                    'Schema Design Critique and Data Integrity'
                ]),
                ilos: [
                    { description: 'Explain relational model concepts, primary/foreign keys, ER notation, and normal forms.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply functional dependency analysis to normalize tables up to 3NF/BCNF and construct SQL queries.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a complete normalized ER schema with complex analytical SQL queries.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Implement database transactions, indexing, and security.',
                totalItems: 25,
                topics: JSON.stringify([
                    'ACID Properties and Transaction Isolation Levels',
                    'Concurrency Control and Locking Protocols',
                    'B-Tree Indexing and Execution Plan Analysis',
                    'Query Optimization Techniques',
                    'Database Roles, Access Control, and Backup Recovery'
                ]),
                ilos: [
                    { description: 'Describe ACID transaction properties, isolation anomalies, and database indexing concepts.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Analyze query execution plans and apply indexing strategies to optimize database performance.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a database security, role-based access, and backup recovery architecture.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS322L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Apply SDLC methodologies to plan and document software projects.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Software Development Life Cycle Models',
                    'Functional and Non-Functional Requirements Elicitation',
                    'UML Use Case, Class, and Sequence Modeling',
                    'Software Estimation (COCOMO, Planning Poker)',
                    'Software Requirements Specification Review'
                ]),
                ilos: [
                    { description: 'Explain SDLC process models, requirements categories, and UML diagram notations.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply requirements elicitation and UML modeling to analyze system behavior.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate effort estimates and formulate a complete Software Requirements Specification.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Implement and test software following agile practices.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Agile Manifesto, Scrum Roles, and Backlog Prioritization',
                    'Git Branching and Pull Request Workflows',
                    'Continuous Integration Pipelines',
                    'Unit, Integration, and System Testing',
                    'Test Coverage Evaluation and Quality Assurance'
                ]),
                ilos: [
                    { description: 'Describe Agile ceremonies, MoSCoW prioritization, Git workflows, and software testing levels.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply version control branching and CI workflows to integrate and test software modules.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a comprehensive multi-level test suite for an Agile release.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS331L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Explain network architectures, protocols, and the OSI model.',
                totalItems: 25,
                topics: JSON.stringify([
                    'OSI and TCP/IP Layered Architectures',
                    'Encapsulation, Addressing, and Packet Switching',
                    'IPv4/IPv6 Subnetting and Routing Tables',
                    'TCP vs. UDP Transport Mechanisms',
                    'Packet Capture Analysis with Wireshark'
                ]),
                ilos: [
                    { description: 'Describe OSI and TCP/IP layers, encapsulation, and packet switching principles.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply IP subnetting calculations and analyze TCP/UDP packet captures in Wireshark.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate transport protocol behavior and design an efficient segmented IP addressing scheme.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Design and secure small-to-medium enterprise networks.',
                totalItems: 25,
                topics: JSON.stringify([
                    'VLAN Segmentation and Spanning Tree Protocol',
                    'Link Aggregation and Switch Redundancy',
                    'Firewalls and Access Control Lists (ACLs)',
                    'Network Diagnostics (Ping, Traceroute, DNS)',
                    'Enterprise Network Architecture Design'
                ]),
                ilos: [
                    { description: 'Identify VLAN concepts, Spanning Tree Protocol roles, firewall types, and diagnostic commands.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Configure VLANs and firewall ACLs and analyze connectivity faults using diagnostic tools.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Design and evaluate a redundant, secure small-to-medium enterprise network topology.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS341L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Explain foundational AI concepts including search and knowledge representation.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Intelligent Agents and Problem Formulation',
                    'Uninformed vs. Informed Search (BFS, DFS, A*)',
                    'Propositional and First-Order Logic',
                    'Logical Inference and Resolution',
                    'Constraint Satisfaction Problems and Heuristics'
                ]),
                ilos: [
                    { description: 'Compare uninformed and informed search strategies (BFS, DFS, A*) in terms of completeness and optimality.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply first-order logic representation and analyze backtracking with forward checking in CSPs.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate search and CSP heuristics and design an efficient constraint satisfaction solver.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Apply machine learning algorithms to structured datasets.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Supervised Learning (Regression, Decision Trees, SVM)',
                    'Kernel Functions and Non-Linear Separability',
                    'Unsupervised Clustering (K-Means, Hierarchical)',
                    'Feature Scaling, Encoding, and PCA',
                    'Model Evaluation Trade-Offs (Precision, Recall, F1)'
                ]),
                ilos: [
                    { description: 'Explain supervised and unsupervised learning algorithms, kernel concepts, and feature preprocessing.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply K-Means and hierarchical clustering and analyze dendrograms and SSE elbow plots.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate classification metrics and design an end-to-end feature preprocessing and modeling pipeline.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    },
    {
        courseCode: 'BSCS351L',
        outcomes: [
            {
                co: 'CO1',
                description: 'Identify cybersecurity threats, vulnerabilities, and risk management frameworks.',
                totalItems: 25,
                topics: JSON.stringify([
                    'CIA Triad and Common Attack Vectors',
                    'Phishing, Malware, DDoS, and MITM Mechanics',
                    'NIST and ISO 27001 Risk Assessment Frameworks',
                    'Symmetric, Asymmetric, and Hashing Cryptography',
                    'Threat Modeling and Risk Prioritization'
                ]),
                ilos: [
                    { description: 'Classify common cybersecurity attack vectors, vulnerability categories, and cryptographic primitives.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Apply NIST and ISO 27001 frameworks to analyze organizational security risks.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate threat models and design a prioritized cryptographic and risk mitigation plan.', hours: 10, percentage: 50, items: 16 }
                ]
            },
            {
                co: 'CO2',
                description: 'Implement security controls for network and application defence.',
                totalItems: 25,
                topics: JSON.stringify([
                    'Intrusion Detection and SIEM Monitoring',
                    'Vulnerability Scanning and Penetration Testing',
                    'Application Security Hardening',
                    'Incident Response Lifecycle and Containment',
                    'Recovery Playbooks and Post-Incident Review'
                ]),
                ilos: [
                    { description: 'Explain IDS/SIEM monitoring principles, vulnerability scanning stages, and incident response phases.', hours: 4, percentage: 20, items: 3 },
                    { description: 'Configure IDS rules and analyze vulnerability scan findings to pinpoint system weaknesses.', hours: 6, percentage: 30, items: 6 },
                    { description: 'Evaluate security posture and create an actionable incident response and recovery playbook.', hours: 10, percentage: 50, items: 16 }
                ]
            }
        ]
    }
];

// Standard COAEP Assessment Tools per course, CO, and ILO:
//   ILO1 (index 0) -> ALWAYS Objective-Type
//   ILO2 (index 1) -> Non-Objective (Applying / Analyzing)
//   ILO3 (index 2) -> Non-Objective (Evaluating / Creating)
export const ASSESSMENT_TOOLS = {
    BSCS313L: {
        CO1: ['Objective-Type Written Exam', 'Persona & Empathy Map Rubric', 'Card Sorting & IA Design Rubric'],
        CO2: ['Objective-Type Assessment', 'Heuristic & Wireframe Analysis Rubric', 'UI Prototype & Visual Design Rubric']
    },
    BSCS212L: {
        CO1: ['Objective-Type Written Exam', 'Responsive Layout Lab Rubric', 'Interactive DOM Practical Rubric'],
        CO2: ['Objective-Type Assessment', 'Objective Quiz & SPA Practical Task', 'Performance Profiling Audit Rubric']
    },
    BSCS111L: {
        CO1: ['Objective-Type Written Exam', 'Objective-Type Problem-Solving Exam', 'Python Data Structures Design Rubric'],
        CO2: ['Objective-Type Assessment', 'TDD & File I/O Lab Rubric', 'Robust Application Design Rubric']
    },
    BSCS214L: {
        CO1: ['Objective-Type Written Exam', 'Sorting & Search Lab Rubric', 'Algorithm Trade-Off Design Rubric'],
        CO2: ['Objective-Type Written Exam', 'Data Structures Implementation Rubric', 'Graph Routing Design Rubric']
    },
    BSCS315L: {
        CO1: ['Objective-Type Written Exam', 'Virtual Memory Analysis Rubric', 'Deadlock Strategy Evaluation Rubric'],
        CO2: ['Objective-Type Assessment', 'Concurrency & IPC Lab Rubric', 'CPU Scheduling Simulation Rubric']
    },
    BSCS321L: {
        CO1: ['Objective-Type Written Exam', 'Normalization & SQL Lab Rubric', 'ER Schema & Query Design Rubric'],
        CO2: ['Objective-Type Assessment', 'Query Optimization Lab Rubric', 'Database Security Architecture Rubric']
    },
    BSCS322L: {
        CO1: ['Objective-Type Written Exam', 'UML System Modeling Rubric', 'Requirements Specification Rubric'],
        CO2: ['Objective-Type Assessment', 'Agile CI/CD Workflow Lab Rubric', 'Test Suite Evaluation Rubric']
    },
    BSCS331L: {
        CO1: ['Objective-Type Written Exam', 'Subnetting & Wireshark Lab Rubric', 'Network Addressing Design Rubric'],
        CO2: ['Objective-Type Assessment', 'VLAN & Firewall ACL Lab Rubric', 'Enterprise Topology Design Rubric']
    },
    BSCS341L: {
        CO1: ['Objective-Type Written Exam', 'FOL & CSP Analysis Lab Rubric', 'CSP Solver Design Rubric'],
        CO2: ['Objective-Type Written Exam', 'Clustering Analysis Lab Rubric', 'ML Preprocessing Pipeline Rubric']
    },
    BSCS351L: {
        CO1: ['Objective-Type Written Exam', 'NIST Risk Assessment Rubric', 'Threat Mitigation Plan Rubric'],
        CO2: ['Objective-Type Assessment', 'IDS & Vulnerability Lab Rubric', 'Incident Response Playbook Rubric']
    },
    BSCS221L: {
        CO1: ['Objective-Type Written Exam', 'Encapsulation & Modular Lab Rubric', 'Design Patterns Project Rubric'],
        CO2: ['Objective-Type Assessment', 'Collections & Exception Lab Rubric', 'Java I/O Application Design Rubric']
    },
    BSCS222L: {
        CO1: ['Objective-Type Written Exam', 'Truth Tables & Relations Lab Rubric', 'Mathematical Proof Evaluation Rubric'],
        CO2: ['Objective-Type Written Exam', 'Combinatorics Modeling Rubric', 'Graph Coloring Design Rubric']
    },
    BSCS312L: {
        CO1: ['Objective-Type Written Exam', 'Advanced SQL & Normalization Rubric', 'Stored Procedures Design Rubric'],
        CO2: ['Objective-Type Assessment', 'Indexing & Concurrency Lab Rubric', 'RBAC Security Architecture Rubric']
    },
    BSCS324L: {
        CO1: ['Objective-Type Written Exam', 'Microservices Architecture Rubric', 'Code Quality & Refactoring Rubric'],
        CO2: ['Objective-Type Assessment', 'CI/CD & Kubernetes Lab Rubric', 'Infrastructure-as-Code Design Rubric']
    },
    BSCS342L: {
        CO1: ['Objective-Type Written Exam', 'Supervised Model Lab Rubric', 'Clustering Pipeline Design Rubric'],
        CO2: ['Objective-Type Assessment', 'Hyperparameter Tuning Lab Rubric', 'Model Regularization Evaluation Rubric'],
        CO3: ['Objective-Type Written Exam', 'Hyperparameter Optimization Rubric'],
        CO4: ['Objective-Type Written Exam', 'Model Monitoring Deployment Rubric']
    },
    BSCS223L: {
        CO1: ['Objective-Type Written Exam', 'REST API Implementation Lab Rubric', 'Secure Full-Stack Auth Rubric'],
        CO2: ['Objective-Type Assessment', 'Cloud Observability Lab Rubric', 'Release Strategy Architecture Rubric']
    },
    BSCS314L: {
        CO1: ['Objective-Type Written Exam', 'Multiplexing Analysis Lab Rubric', 'Error Control Evaluation Rubric'],
        CO2: ['Objective-Type Assessment', 'Routing & Subnetting Lab Rubric', 'Wireshark Diagnostic Design Rubric']
    },
    BSCS323L: {
        CO1: ['Objective-Type Written Exam', 'UML Process Modeling Rubric', 'Requirements Validation Rubric'],
        CO2: ['Objective-Type Assessment', 'Technical Specification Rubric', 'ATAM Architecture Evaluation Rubric']
    },
    BSCS332L: {
        CO1: ['Objective-Type Written Exam', 'Applied Cryptography Lab Rubric', 'PKI Authentication Design Rubric'],
        CO2: ['Objective-Type Assessment', 'Firewall & IDS Tuning Lab Rubric', 'Zero-Trust VPN Architecture Rubric']
    },
    BSCS413L: {
        CO1: ['Objective-Type Assessment', 'WBS & Risk Register Rubric', 'Agile Sprint Review Rubric'],
        CO2: ['Objective-Type Assessment', 'System Documentation Rubric', 'Capstone Solution Defense Rubric']
    }
};

export function getAssessmentTool(courseCode, co, iloIdx) {
    const courseMap = ASSESSMENT_TOOLS[courseCode];
    if (courseMap && courseMap[co] && courseMap[co][iloIdx]) {
        return courseMap[co][iloIdx];
    }
    return iloIdx === 0 ? 'Objective-Type Written Exam' : 'Performance Task Rubric';
}

export function getAttachmentDisplayFilename(courseCode, co, iloIdx, type) {
    if (iloIdx === 0 || type === 'objective') {
        return `${courseCode}_Midterm_Exam_PartA.pdf`;
    }
    if (iloIdx === 1) {
        return `${courseCode}_Project_Rubric.pdf`;
    }
    return `${courseCode}_Performance_Rubric.pdf`;
}

export function getPointRowInstructions(courseCode, co, iloIdx) {
    const INSTRUCTION_VARIANTS = {
        BSCS214L: {
            CO1: [
                { ref1: 'Part I: Asymptotic Notation Definitions (Big-O, Big-Ω, Big-Θ)', ref2: 'Part II: Growth-Rate Complexity Comparisons' },
                { ref1: 'Part I: Quicksort & Mergesort Implementation', ref2: 'Part II: Binary Search & Recurrence Analysis' },
                { ref1: 'Part I: Recursion vs. Iteration Space-Time Evaluation', ref2: 'Part II: Hybrid Sorting Strategy Design' }
            ],
            CO2: [
                { ref1: 'Part I: Linked Lists, Stacks & Queues Memory Layout', ref2: 'Part II: Sentinel Nodes & Boundary Conditions' },
                { ref1: 'Part I: Pointer-Based Data Structure Implementation', ref2: 'Part II: Hash Collision Resolution Trade-Off Analysis' },
                { ref1: 'Part I: Shortest-Path Algorithm Evaluation (Dijkstra, Bellman-Ford, A*)', ref2: 'Part II: Custom Graph Representation & Routing Design' }
            ]
        },
        BSCS222L: {
            CO1: [
                { ref1: 'Part I: Logical Connectives & Quantifier Notation', ref2: 'Part II: Propositional vs. Predicate Logic Explanation' },
                { ref1: 'Part I: Truth Tables & Equivalence Proofs', ref2: 'Part II: Set Operations & Relation Matrix Analysis' },
                { ref1: 'Part I: Flawed Mathematical Induction Critique', ref2: 'Part II: Mathematical Induction Proof Construction' }
            ],
            CO2: [
                { ref1: 'Part I: Graph Terminology & Handshaking Lemma', ref2: 'Part II: Degree Sequences & Isomorphism Conditions' },
                { ref1: 'Part I: Permutations & Combinations Word Problems', ref2: 'Part II: Combinatorial Modeling & Pigeonhole Analysis' },
                { ref1: 'Part I: Graph Model Selection & Justification', ref2: 'Part II: Graph-Coloring Exam Timetable Design' }
            ]
        },
        BSCS324L: {
            CO1: [
                { ref1: 'Part I: Agile Ceremonies & Process Metrics', ref2: 'Part II: Sprint Backlog Prioritization (MoSCoW / WSJF)' },
                { ref1: 'Part I: Scrum Sprint Planning & Velocity Constraints', ref2: 'Part II: Microservices vs. Monolith Architecture Analysis' },
                { ref1: 'Part I: Static Analysis & Technical Debt Audit', ref2: 'Part II: Architectural Refactoring Proposal' }
            ],
            CO2: [
                { ref1: 'Part I: CI/CD Pipeline Stages & Release Gates', ref2: 'Part II: Continuous Delivery vs. Continuous Deployment' },
                { ref1: 'Part I: Automated CI/CD Pipeline & Rollback Handling', ref2: 'Part II: Kubernetes Orchestration Trade-Off Analysis' },
                { ref1: 'Part I: Rolling-Update vs. Blue-Green Deployment Evaluation', ref2: 'Part II: Infrastructure-as-Code Provisioning Design' }
            ]
        },
        BSCS341L: {
            CO1: [
                { ref1: 'Part I: Uninformed vs. Informed Search Properties', ref2: 'Part II: A* Search Admissibility & Consistency' },
                { ref1: 'Part I: First-Order Logic & Nested Quantifiers', ref2: 'Part II: CSP Backtracking, Forward Checking & AC-3' },
                { ref1: 'Part I: MRV & LCV Heuristic Evaluation', ref2: 'Part II: Constraint Satisfaction Solver Design' }
            ],
            CO2: [
                { ref1: 'Part I: Supervised Learning & Kernel Selection', ref2: 'Part II: Feature Preprocessing & Non-Linear Separability' },
                { ref1: 'Part I: K-Means Clustering & SSE Elbow Method', ref2: 'Part II: Hierarchical Dendrogram Cut Analysis' },
                { ref1: 'Part I: Precision, Recall, F1 & PCA Trade-Off Evaluation', ref2: 'Part II: End-to-End Preprocessing Pipeline Design' }
            ]
        },
        BSCS313L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (HCI Foundations & Mental Models)', ref2: 'Test II: Identification & True/False (Cognitive Psychology)' },
                { ref1: 'Task 1: User Persona Construction from Research Findings', ref2: 'Task 2: Empathy Map Analysis' },
                { ref1: 'Task 1: Navigation Structure Evaluation (Card Sorting)', ref2: 'Task 2: Information Architecture Design' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (UCD & ISO 9241-210 Standards)', ref2: 'Test II: Identification & True/False (Nielsen Heuristics)' },
                { ref1: 'Task 1: Heuristic Inspection & Usability Issue Analysis', ref2: 'Task 2: Low-Fidelity Wireframe & User Flow Analysis' },
                { ref1: 'Task 1: Gestalt & Color Theory Usability Evaluation', ref2: 'Task 2: Interactive UI Prototype Design' }
            ]
        },
        BSCS212L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (HTML5 & CSS Specificity)', ref2: 'Test II: Identification & True/False (Web Accessibility)' },
                { ref1: 'Lab Task 1: Responsive Grid & Flexbox Layout', ref2: 'Lab Task 2: Multi-Viewport Media Query Analysis' },
                { ref1: 'Task 1: Accessibility & Validation Critique', ref2: 'Task 2: Interactive DOM Event Web Page' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (SPA & Component Architecture)', ref2: 'Test II: Identification & True/False (State & Routing)' },
                { ref1: 'Part I: Objective Quiz (Client-Side Routing & APIs)', ref2: 'Part II: SPA State & Async Fetch Practical Task' },
                { ref1: 'Task 1: Browser Profiling Performance Audit', ref2: 'Task 2: Front-End Optimization Plan' }
            ]
        },
        BSCS111L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (Python Syntax & Control Flow)', ref2: 'Test II: Identification & True/False (Core Programming Concepts)' },
                { ref1: 'Test I: Code Tracing & Output Prediction', ref2: 'Test II: Debugging & Logic Error Analysis' },
                { ref1: 'Task 1: Algorithm Efficiency Critique', ref2: 'Task 2: Modular Python Program Design' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (File I/O & Exception Handling)', ref2: 'Test II: Identification & True/False (Testing Concepts)' },
                { ref1: 'Lab Task 1: File I/O & Data Structure Lab', ref2: 'Lab Task 2: Test-Driven Debugging Analysis' },
                { ref1: 'Task 1: Unit Test Suite Evaluation', ref2: 'Task 2: Fault-Tolerant Application Design' }
            ]
        },
        BSCS315L: [
            { ref1: 'Test I: Multiple Choice (OS Concepts)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Lab Task 1: Address Translation', ref2: 'Lab Task 2: Synchronization Analysis' },
            { ref1: 'Task 1: Deadlock Strategy Critique', ref2: 'Task 2: CPU Scheduler Design' }
        ],
        BSCS321L: [
            { ref1: 'Test I: Multiple Choice (Relational Model)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Lab Task 1: Normalization to BCNF', ref2: 'Lab Task 2: Execution Plan Analysis' },
            { ref1: 'Task 1: Schema Design Critique', ref2: 'Task 2: Database Security Architecture' }
        ],
        BSCS322L: [
            { ref1: 'Test I: Multiple Choice (SDLC & Agile)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Task 1: UML Use Case & Sequence', ref2: 'Task 2: CI Workflow Analysis' },
            { ref1: 'Task 1: Effort Estimate Evaluation', ref2: 'Task 2: SRS & Test Suite Design' }
        ],
        BSCS331L: [
            { ref1: 'Test I: Multiple Choice (OSI & TCP/IP)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Lab Task 1: IPv4 Subnetting', ref2: 'Lab Task 2: Wireshark Trace Analysis' },
            { ref1: 'Task 1: Protocol Efficiency Critique', ref2: 'Task 2: Enterprise Network Design' }
        ],
        BSCS351L: [
            { ref1: 'Test I: Multiple Choice (Threat Vectors)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Lab Task 1: NIST Risk Mapping', ref2: 'Lab Task 2: Vulnerability Scan Analysis' },
            { ref1: 'Task 1: Threat Model Evaluation', ref2: 'Task 2: Incident Response Playbook' }
        ],
        BSCS221L: [
            { ref1: 'Test I: Multiple Choice (OOP Concepts)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Lab Task 1: Encapsulation & Interfaces', ref2: 'Lab Task 2: Collections Analysis' },
            { ref1: 'Task 1: Pattern Trade-Off Evaluation', ref2: 'Task 2: Modular Java System Design' }
        ],
        BSCS312L: [
            { ref1: 'Test I: Multiple Choice (Database Concepts)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Lab Task 1: Window Functions & CTE', ref2: 'Lab Task 2: Index Performance Analysis' },
            { ref1: 'Task 1: Concurrency Critique', ref2: 'Task 2: Stored Procedure & RBAC Design' }
        ],
        BSCS342L: [
            { ref1: 'Test I: Multiple Choice (ML Foundations)', ref2: 'Test II: Identification & True/False' },
            { ref1: 'Lab Task 1: Model Training & Tuning', ref2: 'Lab Task 2: Validation Metrics Analysis' },
            { ref1: 'Task 1: Overfitting Critique', ref2: 'Task 2: End-to-End ML Pipeline Design' }
        ],
        BSCS223L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (React & Web APIs)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Lab Task 1: Express REST Endpoints', ref2: 'Lab Task 2: React State Synchronization' },
                { ref1: 'Task 1: Security Audit Evaluation', ref2: 'Task 2: Full-Stack Auth Architecture' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (Cloud & Observability)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Lab Task 1: Application Monitoring Setup', ref2: 'Lab Task 2: Observability Log Analysis' },
                { ref1: 'Task 1: Deployment Risk Evaluation', ref2: 'Task 2: Cloud Rollout Architecture' }
            ]
        },
        BSCS314L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (Signal Transmission)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Lab Task 1: Multiplexing & CRC/Hamming', ref2: 'Lab Task 2: TDM/CDMA Efficiency Analysis' },
                { ref1: 'Task 1: Error-Control Evaluation', ref2: 'Task 2: Reliable Data-Link Configuration' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (VLSM, VLAN & Routing)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Lab Task 1: VLSM Subnet & Dynamic Routing Lab', ref2: 'Lab Task 2: Routing Table Analysis' },
                { ref1: 'Task 1: Wireshark Performance Evaluation', ref2: 'Task 2: Diagnostic Network Plan' }
            ]
        },
        BSCS323L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (Systems Analysis)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Task 1: UML Activity & Sequence', ref2: 'Task 2: Workflow Analysis' },
                { ref1: 'Task 1: Requirements Completeness Audit', ref2: 'Task 2: Traceability Matrix Design' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (Software Architecture)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Task 1: Component & API Contract Design', ref2: 'Task 2: Specification Analysis' },
                { ref1: 'Task 1: ATAM Architecture Critique', ref2: 'Task 2: Technical Blueprint Design' }
            ]
        },
        BSCS332L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (Applied Cryptography)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Lab Task 1: AES/RSA Encryption Lab', ref2: 'Lab Task 2: Hashing & Integrity Analysis' },
                { ref1: 'Task 1: Authentication Threat Evaluation', ref2: 'Task 2: PKI Certificate Workflow Design' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (Firewalls, IDS & VPNs)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Lab Task 1: Firewall ACL Configuration Lab', ref2: 'Lab Task 2: Snort IDS Rule Analysis' },
                { ref1: 'Task 1: Security Posture Evaluation', ref2: 'Task 2: Zero-Trust VPN Design' }
            ]
        },
        BSCS413L: {
            CO1: [
                { ref1: 'Test I: Multiple Choice (PM & Agile)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Task 1: WBS & Risk Register', ref2: 'Task 2: Resource Allocation Analysis' },
                { ref1: 'Task 1: Sprint Velocity Evaluation', ref2: 'Task 2: Adaptive Project Delivery Plan' }
            ],
            CO2: [
                { ref1: 'Test I: Multiple Choice (Quality & Documentation)', ref2: 'Test II: Identification & True/False' },
                { ref1: 'Task 1: Test Coverage & API Documentation', ref2: 'Task 2: Architecture Documentation' },
                { ref1: 'Task 1: System Readiness Evaluation', ref2: 'Task 2: Capstone Defense Deliverable' }
            ]
        }
    };

    const courseEntry = INSTRUCTION_VARIANTS[courseCode];
    const courseList = Array.isArray(courseEntry) ? courseEntry : (courseEntry?.[co] || courseEntry?.CO1);
    if (courseList && courseList[iloIdx]) {
        return courseList[iloIdx];
    }
    return iloIdx === 0
        ? { ref1: 'Test I: Multiple Choice', ref2: 'Test II: Identification & True/False' }
        : { ref1: 'Task 1: Practical Application', ref2: 'Task 2: Rubric Deliverable' };
}

export async function createItemsForCourse(courseCode) {
    const statusRow = await TosStatus.findOne({ where: { courseCode, examPeriod: 'Midterm' } });
    const isDraft = !statusRow || statusRow.status === 'draft';
    if (isDraft && courseCode !== 'BSCS313L') return;

    const courseRow = await Course.findByPk(courseCode);
    const courseName = courseRow?.name || courseCode;

    const outcomeRows = await CourseOutcome.findAll({
        where: { courseCode, co: ['CO1', 'CO2'] },
        include: [{ model: IloItem, as: 'ilos' }],
        order: [['co', 'ASC']]
    });

    const getCognitiveLevelsForIlo = (iloIdx) => {
        if (iloIdx === 0) return ['Remembering', 'Understanding'];
        if (iloIdx === 1) return ['Applying', 'Analyzing'];
        return ['Evaluating', 'Creating'];
    };

    const uploadDir = path.join(__dirname, 'uploads');
    if (!fsMod.existsSync(uploadDir)) fsMod.mkdirSync(uploadDir, { recursive: true });

    for (const o of outcomeRows) {
        const sortedIlos = [...(o.ilos || [])].sort((a, b) => a.id - b.id);
        for (let iloIdx = 0; iloIdx < sortedIlos.length; iloIdx++) {
            const ilo = sortedIlos[iloIdx];
            const target = ilo.items || 0;
            if (target === 0) continue;

            // If this course/CO/ILO has curated in-app builder items, seed them directly (no redundant PDF needed)
            const curatedBuilder = BUILDER_SEED_ITEMS[courseCode]?.[o.co]?.[iloIdx];
            if (Array.isArray(curatedBuilder) && curatedBuilder.length > 0) {
                for (const item of curatedBuilder) {
                    await AssessmentItem.create({
                        courseCode,
                        examPeriod: 'Midterm',
                        iloId: ilo.id,
                        attachmentId: null,
                        source: 'builder',
                        itemType: item.itemType,
                        instruction: item.instruction,
                        points: item.points,
                        cognitiveLevel: item.cognitiveLevel,
                        span: 1,
                        detailsJson: JSON.stringify(item.details || {})
                    });
                }
                continue;
            }

            const levels = getCognitiveLevelsForIlo(iloIdx);
            let pts1, pts2;
            if (o.co === 'CO1') {
                if (iloIdx === 0) { pts1 = 1; pts2 = 2; }
                else if (iloIdx === 1) { pts1 = 3; pts2 = 3; }
                else { pts1 = 8; pts2 = 8; }
            } else {
                if (iloIdx === 0) { pts1 = 2; pts2 = 1; }
                else if (iloIdx === 1) { pts1 = 3; pts2 = 3; }
                else { pts1 = 7; pts2 = 9; }
            }

            const { ref1, ref2 } = getPointRowInstructions(courseCode, o.co, iloIdx);
            const rowsToCreate = [];
            if (pts1 > 0) rowsToCreate.push({ points: pts1, cognitiveLevel: levels[0], ref: ref1 });
            if (pts2 > 0) rowsToCreate.push({ points: pts2, cognitiveLevel: levels[1], ref: ref2 });

            // ILO1 (index 0) is ALWAYS objective; ILO2 & ILO3 are ALWAYS non-objective
            const type = iloIdx === 0 ? 'objective' : 'non-objective';
            const filename = `${courseCode}_${o.co}_ILO${iloIdx + 1}_${type}.pdf`;
            const displayFilename = getAttachmentDisplayFilename(courseCode, o.co, iloIdx, type);
            const filepath = path.join(uploadDir, filename);

            const actualSize = writeAssessmentPdf(filepath, {
                courseCode,
                courseName,
                co: o.co,
                coDescription: o.description || '',
                iloNumber: iloIdx + 1,
                iloDescription: ilo.description || '',
                assessmentTool: ilo.assessmentTool || getAssessmentTool(courseCode, o.co, iloIdx),
                topicsRaw: o.topics,
                type,
                rowsToCreate
            });

            const att = await IloAttachment.create({
                courseCode: courseCode,
                examPeriod: 'Midterm',
                iloId: ilo.id,
                filename: displayFilename,
                filepath: filename,
                type,
                size: actualSize
            });

            for (const row of rowsToCreate) {
                await AssessmentItem.create({
                    courseCode: courseCode,
                    examPeriod: 'Midterm',
                    iloId: ilo.id,
                    attachmentId: att.id,
                    source: 'file',
                    instruction: row.ref,
                    points: row.points,
                    span: row.points,
                    cognitiveLevel: row.cognitiveLevel
                });
            }
        }
    }
}

async function seed() {
    await sequelize.sync({ force: true });
    await Course.bulkCreate(courses);
    await TosStatus.bulkCreate(statuses);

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

    for (const data of courseData) {
        await createItemsForCourse(data.courseCode);
    }

    await seedNewCourses();

    await seedReturnedComments();

    await seedPendingAlignmentResults();
}

async function seedPendingAlignmentResults() {
    const CATS = ['ilo', 'co', 'topics', 'bloom', 'tool', 'scoring'];
    const WARNINGS = {
        'BSCS221L|CO2|ILO2': {
            category: 'scoring',
            summary: 'Holistic rubric clearly separates 6/4/2-pt bands; adding a brief sample error-log output would tighten inter-rater consistency.',
            message: 'Holistic rubric clearly separates 6/4/2-pt performance bands, though adding a 1-sentence sample of expected per-line error log format would tighten grading consistency.'
        },
        'BSCS331L|CO1|ILO2': {
            category: 'bloom',
            summary: 'Task combines subnetting calculation (Applying) and Wireshark packet diagnosis (Analyzing); consider noting sub-point weights.',
            message: 'Task asks for both VLSM calculation (Applying) and TCP/UDP packet trace diagnosis (Analyzing). Explicitly indicating the sub-point split in the answer guide will clarify Bloom balance.'
        }
    };

    const pendingStatuses = await TosStatus.findAll({ where: { status: 'pending', examPeriod: 'Midterm' } });
    for (const st of pendingStatuses) {
        const course = await Course.findOne({
            where: { code: st.courseCode },
            include: [{ model: CourseOutcome, as: 'outcomes', include: [{ model: IloItem, as: 'ilos' }] }]
        });
        if (!course) continue;
        for (const co of (course.outcomes || []).filter(o => o.co === 'CO1' || o.co === 'CO2')) {
            const sortedIlos = [...(co.ilos || [])].sort((a, b) => a.id - b.id);
            for (let idx = 0; idx < sortedIlos.length; idx++) {
                const ilo = sortedIlos[idx];
                const iloLabel = `ILO${idx + 1}`;
                const warn = WARNINGS[`${st.courseCode}|${co.co}|${iloLabel}`] || null;
                const overallStatus = warn ? 'warning' : 'aligned';
                const categories = {};
                const categoryNotes = {};
                CATS.forEach(cat => {
                    categories[cat] = (warn && warn.category === cat) ? 'warning' : 'aligned';
                    categoryNotes[cat] = (warn && warn.category === cat)
                        ? warn.message
                        : 'Verified during pre-submission alignment check.';
                });
                const resultObj = {
                    model: 'gemini-2.5-flash',
                    source: 'pre-submit',
                    overallStatus,
                    summary: warn ? warn.summary : 'Constructively aligned across ILO, CO, Topics, Bloom level, COAEP Tool, and Scoring criteria.',
                    categories,
                    categoryNotes,
                    findings: warn ? [{ category: warn.category, severity: 'warning', message: warn.message }] : []
                };
                await AlignmentResult.create({
                    courseCode: st.courseCode,
                    examPeriod: 'Midterm',
                    iloId: ilo.id,
                    scope: 'ilo',
                    attachmentId: null,
                    contentHash: 'pre-submit',
                    overallStatus,
                    resultJson: JSON.stringify(resultObj)
                });
            }
        }
    }
    console.log(`Seeded pre-submission alignment results for ${pendingStatuses.length} pending courses`);
}

export { seed, courses, statuses, courseData };

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
    seed()
        .then(() => { console.log('Seed completed successfully'); process.exit(0); })
        .catch(err => { console.error(err); process.exit(1); });
}
